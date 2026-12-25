import type {
  DomChanges,
  ElementState,
  PageSnapshot,
  RecordedEvent,
  SerializedChild,
  SerializedElement,
  SerializedNode,
  SerializedRoot,
} from '../shared/types.ts'
import { splitRules } from './css.ts'

/** Real pages stay far below this. Made-up ones may not, and every walk up the tree gets slower with it. */
export const MAX_DEPTH = 1000

/** A node of a page that exists only as data. Siblings are linked, so inserting never has to search. */
export type PageNode = {
  id: number
  type: SerializedNode['type']
  /** The host element when this is a shadow root or a frame's document. */
  parent: PageNode | null
  previous: PageNode | null
  next: PageNode | null
  first: PageNode | null
  last: PageNode | null
  tagName: string
  namespace?: string
  attributes: Record<string, string>
  text: string
  state?: ElementState
  css?: string
  /** The rules in css, once they are being changed one by one. */
  rules?: string[]
  root: PageNode | null
  adopted?: number[]
  doctype?: { name: string; publicId: string; systemId: string }
}

/** Which nodes an event affected, for code that follows the page over time. */
export type PageUpdate = {
  /** The whole page was replaced. */
  isReset: boolean
  changed: PageNode[]
  /** Nodes that are gone, not nodes that only moved. */
  removed: PageNode[]
}

/**
 * Replays recorded events without a browser.
 *
 * It keeps just enough of the DOM's behavior to answer "what did the page look like at this moment", so the server can
 * make its own snapshots, and the player can skip ahead without rendering what it skips.
 */
export class VirtualPage {
  document: PageNode | null = null
  width = 0
  height = 0
  private focus: number | null = null
  private pointer: [x: number, y: number] | undefined
  private nodes = new Map<number, PageNode>()
  private sheets = new Map<number, string>()
  private scroll = new Map<number, [x: number, y: number]>()

  get(id: number): PageNode | undefined {
    return this.nodes.get(id)
  }

  get size(): number {
    return this.nodes.size
  }

  apply(event: RecordedEvent): PageUpdate {
    switch (event.type) {
      case 'snapshot':
        this.load(event)
        return { isReset: true, changed: this.document ? [this.document] : [], removed: [] }
      case 'mutation':
        return this.mutate(event)
      case 'input':
        return this.changeNode(event.id, (node) => setState(node, event.state))
      case 'rule':
        return this.changeNode(event.id, (node) => changeRule(node, event.index, event.rule))
      case 'scroll':
        if (this.nodes.has(event.id)) this.scroll.set(event.id, [event.x, event.y])
        break
      case 'resize':
        this.width = event.width
        this.height = event.height
        break
      case 'focus':
        this.focus = event.id
        break
      case 'click':
        this.pointer = [event.x, event.y]
        break
      case 'mouse': {
        const [x, y] = event.points.at(-1) ?? this.pointer ?? [0, 0]
        this.pointer = [x, y]
      }
    }
    return { isReset: false, changed: [], removed: [] }
  }

  /** Returns the page as it is now, in the same format the recorder sends. */
  snapshot(): PageSnapshot | null {
    if (!this.document) return null
    return {
      document: serializeRoot(this.document) as PageSnapshot['document'],
      sheets: Array.from(this.sheets, ([id, css]) => ({ id, css })),
      width: this.width,
      height: this.height,
      scroll: Object.fromEntries([...this.scroll].filter(([, [x, y]]) => x !== 0 || y !== 0)),
      focus: this.focus ?? undefined,
      pointer: this.pointer,
    }
  }

  private load({ document, sheets, width, height, scroll, focus, pointer }: PageSnapshot): void {
    this.nodes.clear()
    this.sheets = new Map(sheets.map(({ id, css }) => [id, css]))
    this.scroll = new Map(Object.entries(scroll).map(([id, offset]) => [Number(id), offset]))
    this.width = width
    this.height = height
    this.focus = focus ?? null
    // A new page does not say where the cursor is, but it will not have moved.
    this.pointer = pointer ?? this.pointer
    this.document = this.buildRoot(document, null)
  }

  private mutate(changes: DomChanges): PageUpdate {
    const changed = new Set<PageNode>()
    for (const { id, css } of changes.sheets ?? []) this.sheets.set(id, css)

    const detached = [...new Set(changes.removes)].map((id) => this.nodes.get(id)).filter((node) => node !== undefined)
    for (const node of detached) {
      if (node.parent) changed.add(node.parent)
      detach(node)
      // Browsers forget where a moved element was scrolled to.
      if (this.scroll.size > 0) for (const { id } of descend(node)) this.scroll.delete(id)
    }
    for (const { parentId, nextId, node } of changes.adds ?? []) {
      const parent = this.nodes.get(parentId)
      if (!parent) continue
      const child = typeof node === 'number' ? this.nodes.get(node) : this.build(node)
      const next = nextId === null ? undefined : this.nodes.get(nextId)
      if (!child || !canContain(parent, child)) continue
      insertBefore(parent, child, next?.parent === parent && next !== child ? next : null)
      changed.add(child)
    }
    for (const { hostId, root } of changes.roots ?? []) {
      const host = this.nodes.get(hostId)
      if (host?.type !== 'element') continue
      if (host.root) this.forget(host.root)
      host.root = this.buildRoot(root, host)
      changed.add(host)
    }
    for (const { id, values } of changes.attributes ?? []) {
      const node = this.nodes.get(id)
      if (!node) continue
      for (const [name, value] of Object.entries(values)) {
        if (value === null) delete node.attributes[name]
        else node.attributes[name] = value
      }
      changed.add(node)
    }
    for (const { id, text } of changes.texts ?? []) {
      const node = this.nodes.get(id)
      if (!node) continue
      node.text = text
      changed.add(node)
    }
    for (const { id, css } of changes.styles ?? []) {
      const node = this.nodes.get(id)
      if (node) this.setCss(node, css)
    }
    for (const { rootId, sheetIds } of changes.adopted ?? []) {
      const root = this.nodes.get(rootId)
      if (root) root.adopted = sheetIds
    }

    const removed = detached.filter((node) => !this.isAttached(node))
    for (const node of removed) this.forget(node)
    return { isReset: false, changed: [...changed].filter((node) => this.isAttached(node)), removed }
  }

  private changeNode(id: number, change: (node: PageNode) => void): PageUpdate {
    const node = this.nodes.get(id)
    if (node) change(node)
    return { isReset: false, changed: node ? [node] : [], removed: [] }
  }

  private setCss(node: PageNode, css: string): void {
    for (const child of childrenOf(node)) this.forget(child)
    node.first = node.last = null
    node.css = css
    node.rules = undefined
  }

  private isAttached(node: PageNode): boolean {
    return closest(node, (current) => current === this.document) !== null
  }

  /** An id that has since been given to a newer node is left alone. */
  private forget(node: PageNode): void {
    for (const removed of descend(node)) {
      if (this.nodes.get(removed.id) !== removed) continue
      this.nodes.delete(removed.id)
      this.scroll.delete(removed.id)
    }
  }

  private build(serialized: SerializedChild): PageNode {
    const node = createNode(serialized)
    this.nodes.set(node.id, node)
    if (serialized.type !== 'element') return node

    if (serialized.css === undefined) this.append(node, serialized.childNodes)
    if (serialized.root) node.root = this.buildRoot(serialized.root, node)
    return node
  }

  private buildRoot(serialized: SerializedRoot, host: PageNode | null): PageNode {
    const root = createNode(serialized)
    root.parent = host
    this.nodes.set(root.id, root)
    this.append(root, serialized.childNodes)
    return root
  }

  private append(parent: PageNode, children: SerializedChild[]): void {
    for (const child of children) insertBefore(parent, this.build(child), null)
  }
}

/** The first match among a node and its ancestors. */
export function closest(node: PageNode, matches: (node: PageNode) => boolean): PageNode | null {
  let depth = 0
  for (let current: PageNode | null = node; current; current = current.parent) {
    if (matches(current)) return current
    if (depth++ > MAX_DEPTH) throw new Error('The page is nested too deeply')
  }
  return null
}

export function* childrenOf(node: PageNode): Generator<PageNode> {
  for (let child = node.first; child; child = child.next) yield child
}

/** Lists a node and everything below it in document order, including shadow roots and frames. */
export function* descend(node: PageNode): Generator<PageNode> {
  const waiting: PageNode[] = [node]
  while (waiting.length > 0) {
    const current = waiting.pop()!
    yield current
    for (let child = current.last; child; child = child.previous) waiting.push(child)
    if (current.root) waiting.push(current.root)
  }
}

function createNode(serialized: SerializedNode): PageNode {
  const node: PageNode = {
    id: serialized.id,
    type: serialized.type,
    parent: null,
    previous: null,
    next: null,
    first: null,
    last: null,
    tagName: '',
    attributes: {},
    text: '',
    root: null,
  }
  switch (serialized.type) {
    case 'element':
      return Object.assign(node, {
        tagName: serialized.tagName,
        namespace: serialized.namespace,
        attributes: { ...serialized.attributes },
        state: serialized.state && { ...serialized.state },
        css: serialized.css,
      })
    case 'doctype': {
      const { name, publicId, systemId } = serialized
      return Object.assign(node, { doctype: { name, publicId, systemId } })
    }
    case 'document':
    case 'shadow':
      return Object.assign(node, { adopted: serialized.adopted })
    default:
      return Object.assign(node, { text: serialized.text })
  }
}

/** A browser refuses to put a node inside itself. A made-up recording may ask for it anyway. */
function canContain(parent: PageNode, child: PageNode): boolean {
  if (child.type === 'document' || child.type === 'shadow') return false
  return closest(parent, (current) => current === child) === null
}

function detach(node: PageNode): void {
  const { parent, previous, next } = node
  if (!parent) return
  if (previous) previous.next = next
  else if (parent.first === node) parent.first = next
  if (next) next.previous = previous
  else if (parent.last === node) parent.last = previous
  node.parent = node.previous = node.next = null
}

function insertBefore(parent: PageNode, node: PageNode, next: PageNode | null): void {
  detach(node)
  const previous = next ? next.previous : parent.last
  node.parent = parent
  node.previous = previous
  node.next = next
  if (previous) previous.next = node
  else parent.first = node
  if (next) next.previous = node
  else parent.last = node
}

function setState(node: PageNode, state: ElementState): void {
  if (state.selected) clearOthers(node, 'selected', (current) => current.tagName === 'select')
  if (state.checked && node.attributes.type === 'radio' && node.attributes.name) {
    clearOthers(node, 'checked', (current) => current.tagName === 'form' || current.type !== 'element')
  }
  node.state = { ...node.state, ...state }
}

/** Selecting an option or radio button clears the others in its group. */
function clearOthers(node: PageNode, key: 'selected' | 'checked', isGroup: (node: PageNode) => boolean): void {
  const group = groupOf(node, isGroup)
  if (!group || 'multiple' in group.attributes) return
  // Something is selected now.
  if (key === 'selected') group.state = undefined
  for (const other of descend(group)) {
    const isPeer = other.tagName === node.tagName && other.attributes.name === node.attributes.name
    if (isPeer && other.state?.[key] && groupOf(other, isGroup) === group) other.state = { ...other.state, [key]: false }
  }
}

function groupOf(node: PageNode, isGroup: (node: PageNode) => boolean): PageNode | null {
  let group = node.parent
  while (group && !isGroup(group)) group = group.parent
  return group
}

function changeRule(node: PageNode, index: number, rule: string | null): void {
  node.rules ??= splitRules(node.css ?? Array.from(childrenOf(node), ({ text }) => text).join(''))
  if (rule === null) node.rules.splice(index, 1)
  else node.rules.splice(index, 0, rule)
}

function serializeRoot(node: PageNode): SerializedRoot {
  return {
    type: node.type as SerializedRoot['type'],
    id: node.id,
    childNodes: Array.from(childrenOf(node), serializeChild),
    adopted: node.adopted,
  }
}

function serializeChild(node: PageNode): SerializedChild {
  switch (node.type) {
    case 'element':
      return serializeElement(node)
    case 'doctype':
      return { type: 'doctype', id: node.id, ...node.doctype! }
    default:
      return { type: node.type as 'text' | 'comment', id: node.id, text: node.text }
  }
}

function serializeElement(node: PageNode): SerializedElement {
  return {
    type: 'element',
    id: node.id,
    tagName: node.tagName,
    namespace: node.namespace,
    attributes: { ...node.attributes },
    childNodes: Array.from(childrenOf(node), serializeChild),
    state: node.state,
    css: node.rules?.join('\n') ?? node.css,
    root: node.root ? serializeRoot(node.root) : undefined,
  }
}
