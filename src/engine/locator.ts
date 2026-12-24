import { childrenOf, descend, type PageNode } from './page.ts'
import { isUnreadable } from './text.ts'

/** How to find an element again, the way a person would describe it if possible. */
export type Locator = {
  /** CSS selectors of the frames around the element, outermost first. */
  frames: string[]
  /** Which of several matches is meant. Left out when there is only one. */
  index?: number
} & (
  | { by: 'testId'; value: string }
  | { by: 'role'; role: string; name: string }
  | { by: 'label' | 'css'; value: string }
)

type Query = Locator extends infer Each ? (Each extends Locator ? Omit<Each, 'frames' | 'index'> : never) : never

const TEST_ID = 'data-testid'
const MASK = '•'
const MAX_NAME = 80
const ROLES: Record<string, string> = {
  button: 'button',
  summary: 'button',
  textarea: 'textbox',
  select: 'combobox',
  option: 'option',
  img: 'img',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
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
const LABELLED_TAGS = new Set(['input', 'select', 'textarea'])
/** Ids that a framework made up are different on every visit. */
const STABLE_ID = /^[a-z][a-z_-]*$/i

export function locate(node: PageNode): Locator {
  const root = documentOf(node)
  const frames = framesAround(root)
  const peers = [...descend(root)].filter((other) => other.type === 'element' && documentOf(other) === root)
  let ambiguous: Locator | null = null
  for (const query of queriesFor(node)) {
    const matches = peers.filter((other) => queriesFor(other).some((candidate) => isSame(candidate, query)))
    if (matches.length === 1) return { ...query, frames }
    ambiguous ??= { ...query, frames, index: matches.indexOf(node) }
  }
  return ambiguous ?? { by: 'css', value: cssPath(node), frames }
}

/** What assistive technology calls an element. Covers the common cases of the specification. */
export function accessibleName(node: PageNode): string {
  const { attributes, tagName } = node
  const labelledBy = attributes['aria-labelledby']
  if (labelledBy) {
    const names = labelledBy.split(/\s+/).map((id) => findById(node, id))
    return clean(names.map((element) => (element ? contentOf(element) : '')).join(' '))
  }
  if (attributes['aria-label']) return clean(attributes['aria-label'])
  if (tagName === 'img') return clean(attributes.alt ?? '')
  if (tagName === 'input' && ['submit', 'button', 'reset'].includes(attributes.type ?? '')) {
    return clean(attributes.value ?? '')
  }
  if (LABELLED_TAGS.has(tagName)) return labelOf(node) || clean(attributes.title ?? attributes.placeholder ?? '')
  return clean(contentOf(node)) || clean(attributes.title ?? '')
}

export function roleOf({ tagName, attributes }: PageNode): string | undefined {
  if (attributes.role) return attributes.role
  if (tagName === 'a') return 'href' in attributes ? 'link' : undefined
  if (tagName === 'input') return INPUT_ROLES[attributes.type ?? 'text']
  return ROLES[tagName]
}

/** Best first. */
function queriesFor(node: PageNode): Query[] {
  const { attributes } = node
  const queries: Query[] = []
  if (attributes[TEST_ID]) queries.push({ by: 'testId', value: attributes[TEST_ID] })
  const role = roleOf(node)
  const name = role || LABELLED_TAGS.has(node.tagName) ? accessibleName(node) : ''
  const isUsable = name !== '' && name.length <= MAX_NAME && !name.includes(MASK)
  if (role && isUsable) queries.push({ by: 'role', role, name })
  else if (isUsable && LABELLED_TAGS.has(node.tagName)) queries.push({ by: 'label', value: name })
  if (attributes.id && STABLE_ID.test(attributes.id)) queries.push({ by: 'css', value: `#${attributes.id}` })
  return queries
}

function isSame(a: Query, b: Query): boolean {
  if (a.by === 'role' && b.by === 'role') return a.role === b.role && a.name === b.name
  return a.by === b.by && 'value' in a && 'value' in b && a.value === b.value
}

function labelOf(field: PageNode): string {
  for (let node = field.parent; node; node = node.parent) if (node.tagName === 'label') return clean(contentOf(node))
  const { id } = field.attributes
  if (!id) return ''
  const label = [...descend(rootOf(field))].find((node) => node.tagName === 'label' && node.attributes.for === id)
  return label ? clean(contentOf(label)) : ''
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

function isInline({ tagName }: PageNode): boolean {
  return ['a', 'abbr', 'b', 'code', 'em', 'i', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'time'].includes(tagName)
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function findById(from: PageNode, id: string): PageNode | undefined {
  return [...descend(rootOf(from))].find((node) => node.attributes.id === id)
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

function framesAround(document: PageNode): string[] {
  const host = document.parent
  return host ? [...framesAround(documentOf(host)), cssPath(host)] : []
}

/** A path from the closest element with a stable id. Playwright looks into open shadow roots by itself. */
function cssPath(node: PageNode): string {
  const { id, title } = node.attributes
  if (id && STABLE_ID.test(id)) return `#${id}`
  if (node.tagName === 'iframe' && title) return `iframe[title=${JSON.stringify(title)}]`
  const { parent } = node
  if (!parent || parent.type === 'document') return node.tagName
  const twins = [...childrenOf(parent)].filter(({ tagName }) => tagName === node.tagName)
  const step = twins.length > 1 ? `${node.tagName}:nth-of-type(${twins.indexOf(node) + 1})` : node.tagName
  return parent.type === 'shadow' ? `${cssPath(parent.parent!)} ${step}` : `${cssPath(parent)} > ${step}`
}
