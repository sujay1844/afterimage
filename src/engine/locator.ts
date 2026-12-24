import { childrenOf, descend, type PageNode } from './page.ts'
import { INLINE_TAGS, isHidden, isUnreadable } from './text.ts'

/** How to find an element again, the way a person would describe it if possible. */
export type Locator = {
  /** CSS selectors of the frames around the element, outermost first. */
  frames: string[]
  /** Which of several matches is meant. Left out when there is only one. */
  index?: number
} & (
  | { by: 'testId'; value: string }
  | { by: 'role'; role: string; name: string }
  | { by: 'label' | 'placeholder' | 'css'; value: string }
)

type Query = Locator extends infer Each ? (Each extends Locator ? Omit<Each, 'frames' | 'index'> : never) : never

const TEST_ID = 'data-testid'
const MASK = '•'
const MAX_NAME = 80
const ROLES: Record<string, string> = {
  button: 'button',
  textarea: 'textbox',
  option: 'option',
  img: 'img',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
}
const INPUT_ROLES: Record<string, string> = {
  checkbox: 'checkbox',
  radio: 'radio',
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  range: 'slider',
  number: 'spinbutton',
  search: 'searchbox',
  text: 'textbox',
  email: 'textbox',
  tel: 'textbox',
  url: 'textbox',
}
/** Only these are named after what is in them. */
const NAMED_BY_CONTENT = new Set(
  `button link heading option checkbox radio tab menuitem menuitemcheckbox menuitemradio switch treeitem cell gridcell row
  columnheader rowheader tooltip`.split(/\s+/),
)
const LABELLED_TAGS = new Set(['input', 'select', 'textarea'])
/** Ids that a framework made up are different on every visit. */
const STABLE_ID = /^[a-z][a-z_-]*$/i

/** Elements by id and labels by the id they are for, in one document or shadow root. */
type Index = { ids: Map<string, PageNode[]>; labels: Map<string, PageNode[]> }

/** Remembers these while one question about the page is answered. After that, the page may have changed. */
class Lookup {
  private readonly indexes = new Map<PageNode, Index>()

  of(node: PageNode): Index {
    const root = rootOf(node)
    const existing = this.indexes.get(root)
    if (existing) return existing
    const elements = [...descend(root)].filter((element) => element.type === 'element')
    const index = {
      ids: Map.groupBy(elements, ({ attributes }) => attributes.id ?? ''),
      labels: Map.groupBy(elements, ({ tagName, attributes }) => (tagName === 'label' && attributes.for) || ''),
    }
    this.indexes.set(root, index)
    return index
  }
}

export function locate(node: PageNode): Locator {
  const lookup = new Lookup()
  const root = documentOf(node)
  const frames = framesAround(root, lookup)
  const peers = peersIn(root)
  let ambiguous: Locator | null = null
  for (const query of queriesFor(node, lookup)) {
    const matches = peers.filter(
      (peer) =>
        // Playwright does not look for roles in what is hidden.
        !(query.by === 'role' && peer.isHidden) && queriesFor(peer.node, lookup).some((other) => isSame(other, query)),
    )
    if (matches.length === 1) return { ...query, frames }
    ambiguous ??= { ...query, frames, index: matches.findIndex((peer) => peer.node === node) }
  }
  return ambiguous ?? { by: 'css', value: cssPath(node, lookup), frames }
}

/** All elements of a document in order, without those in its frames. */
function peersIn(root: PageNode): { node: PageNode; isHidden: boolean }[] {
  const peers: { node: PageNode; isHidden: boolean }[] = []
  const waiting = [{ node: root, isHidden: false }]
  while (waiting.length > 0) {
    const { node, isHidden: isInsideHidden } = waiting.pop()!
    const isGone = isInsideHidden || node.attributes['aria-hidden'] === 'true' || isHidden(node)
    if (node.type === 'element') peers.push({ node, isHidden: isGone })
    for (let child = node.last; child; child = child.previous) waiting.push({ node: child, isHidden: isGone })
    if (node.root?.type === 'shadow') waiting.push({ node: node.root, isHidden: isGone })
  }
  return peers
}

/** What assistive technology calls an element. Covers the common cases of the specification. */
export function accessibleName(node: PageNode, lookup = new Lookup()): string {
  const { attributes, tagName } = node
  const label = labelOf(node, lookup)
  if (label) return label
  if (tagName === 'img') return clean(attributes.alt ?? '')
  if (tagName === 'input' && ['submit', 'button', 'reset'].includes(attributes.type ?? '')) {
    return clean(attributes.value ?? '')
  }
  if (LABELLED_TAGS.has(tagName)) return clean(attributes.title ?? attributes.placeholder ?? '')
  const content = NAMED_BY_CONTENT.has(roleOf(node) ?? '') ? clean(contentOf(node)) : ''
  return content || clean(attributes.title ?? '')
}

export function roleOf({ tagName, attributes }: PageNode): string | undefined {
  if (attributes.role) return attributes.role
  if (tagName === 'a') return 'href' in attributes ? 'link' : undefined
  if (tagName === 'select') return 'multiple' in attributes || Number(attributes.size) > 1 ? 'listbox' : 'combobox'
  if (tagName !== 'input') return ROLES[tagName]
  const role = INPUT_ROLES[attributes.type ?? 'text']
  return attributes.list && (role === 'textbox' || role === 'searchbox') ? 'combobox' : role
}

/** Best first. */
function queriesFor(node: PageNode, lookup: Lookup): Query[] {
  const { attributes } = node
  const queries: Query[] = []
  if (attributes[TEST_ID]) queries.push({ by: 'testId', value: attributes[TEST_ID] })
  const role = roleOf(node)
  const name = role ? accessibleName(node, lookup) : ''
  if (role && isUsable(name)) queries.push({ by: 'role', role, name })
  const label = labelOf(node, lookup)
  if (isUsable(label)) queries.push({ by: 'label', value: label })
  const placeholder = clean(attributes.placeholder ?? '')
  if (isUsable(placeholder)) queries.push({ by: 'placeholder', value: placeholder })
  if (attributes.id && STABLE_ID.test(attributes.id)) queries.push({ by: 'css', value: `#${attributes.id}` })
  return queries
}

function isUsable(name: string): boolean {
  return name !== '' && name.length <= MAX_NAME && !name.includes(MASK)
}

function isSame(a: Query, b: Query): boolean {
  if (a.by === 'role' && b.by === 'role') return a.role === b.role && a.name === b.name
  return a.by === b.by && 'value' in a && 'value' in b && a.value === b.value
}

/** The name an element was given on purpose, as opposed to one that follows from its contents. */
function labelOf(node: PageNode, lookup: Lookup): string {
  const { id, 'aria-label': ariaLabel, 'aria-labelledby': labelledBy } = node.attributes
  if (labelledBy) {
    const names = labelledBy.split(/\s+/).map((other) => lookup.of(node).ids.get(other)?.[0])
    const name = clean(names.map((element) => (element ? element.attributes['aria-label'] || contentOf(element) : '')).join(' '))
    if (name) return name
  }
  if (ariaLabel) return clean(ariaLabel)
  if (!LABELLED_TAGS.has(node.tagName)) return ''
  const labels = new Set(id ? lookup.of(node).labels.get(id) : [])
  for (let around = node.parent; around; around = around.parent) if (around.tagName === 'label') labels.add(around)
  return clean([...labels].map(contentOf).join(' '))
}

/** The text of an element as assistive technology reads it. */
function contentOf(node: PageNode): string {
  let text = ''
  for (const child of childrenOf(node)) {
    if (child.type === 'text') text += child.text
    if (child.type !== 'element' || isUnreadable(child) || child.attributes['aria-hidden'] === 'true') continue
    if (child.attributes['aria-label']) text += ` ${child.attributes['aria-label']} `
    else if (child.tagName === 'img') text += ` ${child.attributes.alt ?? ''} `
    else if (!LABELLED_TAGS.has(child.tagName)) text += isInline(child) ? contentOf(child) : ` ${contentOf(child)} `
  }
  return text
}

/** Unlike other unknown things, custom elements are inline unless a stylesheet says otherwise. */
function isInline({ tagName }: PageNode): boolean {
  return INLINE_TAGS.has(tagName) || tagName.includes('-')
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The document or shadow root an element is in. */
function rootOf(node: PageNode): PageNode {
  let current = node
  while (current.type === 'element' || current.type === 'text') current = current.parent!
  return current
}

function documentOf(node: PageNode): PageNode {
  let current = node
  while (current.type !== 'document' && current.parent) current = current.parent
  return current
}

function framesAround(document: PageNode, lookup: Lookup): string[] {
  const host = document.parent
  return host ? [...framesAround(documentOf(host), lookup), cssPath(host, lookup)] : []
}

/** A path from the closest element with a stable id. Playwright looks into open shadow roots by itself. */
function cssPath(node: PageNode, lookup: Lookup): string {
  const { id, title } = node.attributes
  if (id && STABLE_ID.test(id) && lookup.of(node).ids.get(id)?.length === 1) return `#${id}`
  if (node.tagName === 'iframe' && title) return `iframe[title=${JSON.stringify(title)}]`
  const { parent } = node
  if (!parent || parent.type === 'document') return node.tagName
  const twins = [...childrenOf(parent)].filter(({ tagName }) => tagName === node.tagName)
  const step = twins.length > 1 ? `${node.tagName}:nth-of-type(${twins.indexOf(node) + 1})` : node.tagName
  return parent.type === 'shadow' ? `${cssPath(parent.parent!, lookup)} ${step}` : `${cssPath(parent, lookup)} > ${step}`
}
