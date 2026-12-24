import type { RecordedEvent } from '../shared/types.ts'
import { childrenOf, descend, type PageNode, type PageUpdate } from './page.ts'

/** A piece of text and the time it was on the page. */
export type TextMoment = { nodeId: number; text: string; from: number; to: number }

export const INLINE_TAGS = new Set(
  'a abbr b bdi bdo cite code data del dfn em font i ins kbd label mark q s samp slot small span strong sub sup time u var wbr'.split(' '),
)
const UNREADABLE_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head', 'svg', 'link', 'option'])
const VISIBILITY_ATTRIBUTES = ['hidden', 'style', 'open']
/** Text that is gone sooner than this cannot be read. */
const MIN_DURATION = 100
const MAX_LENGTH = 500

/** Follows which text is on the page, and since when. */
export class TextTimeline {
  private current = new Map<PageNode, { text: string; since: number; isTaken?: boolean }>()
  private readonly emit: (moment: TextMoment) => void

  constructor(emit: (moment: TextMoment) => void) {
    this.emit = emit
  }

  update(event: RecordedEvent, { isReset, changed, removed }: PageUpdate): void {
    const { timestamp } = event
    if (isReset) this.finish(timestamp)
    for (const node of removed) for (const gone of descend(node)) this.set(gone, '', timestamp)

    const blocks = new Set<PageNode>()
    const covered = new Set<PageNode>()
    const affected = idsAffectingDescendants(event)
    for (const node of changed) {
      blocks.add(blockOf(node))
      if (covered.has(node) || !(isReset || affected.has(node.id))) continue
      for (const below of descend(node)) {
        covered.add(below)
        if (isBlock(below)) blocks.add(below)
      }
    }
    for (const block of blocks) this.set(block, isReadable(block) ? textOf(block) : '', timestamp)
  }

  /** Returns text that is still on the page and has not been returned before. It is emitted again when it is gone. */
  takeNew(now: number): TextMoment[] {
    const moments: TextMoment[] = []
    for (const [block, entry] of this.current) {
      if (entry.isTaken) continue
      entry.isTaken = true
      moments.push({ nodeId: block.id, text: entry.text, from: entry.since, to: now })
    }
    return moments
  }

  /** Restores when text appeared, after the page was rebuilt from a checkpoint. */
  resume(moments: TextMoment[]): void {
    const byNode = new Map(moments.map((moment) => [moment.nodeId, moment]))
    for (const [block, entry] of this.current) {
      const moment = byNode.get(block.id)
      if (moment?.text === entry.text) this.current.set(block, { text: entry.text, since: moment.from, isTaken: true })
    }
  }

  /** Ends everything that is still on the page. */
  finish(timestamp: number): void {
    for (const block of [...this.current.keys()]) this.set(block, '', timestamp)
  }

  private set(block: PageNode, text: string, timestamp: number): void {
    const previous = this.current.get(block)
    if ((previous?.text ?? '') === text) return
    if (previous && timestamp - previous.since >= MIN_DURATION) {
      this.emit({ nodeId: block.id, text: previous.text, from: previous.since, to: timestamp })
    }
    if (text) this.current.set(block, { text, since: timestamp })
    else this.current.delete(block)
  }
}

/** Returns the readable text of an element as one line, including text inside nested blocks. */
export function fullTextOf(node: PageNode): string {
  return normalize(collect(node, () => true))
}

function textOf(block: PageNode): string {
  const text = normalize(collect(block, (node) => !isBlock(node)))
  return /[\p{L}\p{N}]/u.test(text) ? text.slice(0, MAX_LENGTH) : ''
}

function collect(node: PageNode, enter: (child: PageNode) => boolean): string {
  let text = ''
  for (const child of childrenOf(node)) {
    if (child.type === 'text') text += child.text
    else if (child.type !== 'element' || isUnreadable(child)) continue
    // Neighbouring elements are nearly always separate things, even if only a stylesheet keeps them apart.
    else if (child.previous?.type === 'element') text += ` ${enter(child) ? collect(child, enter) : ''} `
    else text += enter(child) ? (isBlock(child) ? ` ${collect(child, enter)} ` : collect(child, enter)) : ' '
  }
  return text
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** Nodes that were placed, or whose visibility may have changed, together with everything inside them. */
function idsAffectingDescendants(event: RecordedEvent): Set<number> {
  if (event.type === 'input') return new Set(event.state.layer === undefined ? [] : [event.id])
  if (event.type !== 'mutation') return new Set()
  const { adds = [], roots = [], attributes = [] } = event
  return new Set([
    ...adds.map(({ node }) => (typeof node === 'number' ? node : node.id)),
    ...roots.map(({ hostId }) => hostId),
    ...attributes.filter(({ values }) => VISIBILITY_ATTRIBUTES.some((name) => name in values)).map(({ id }) => id),
  ])
}

function isBlock(node: PageNode): boolean {
  return node.type !== 'text' && node.type !== 'comment' && !INLINE_TAGS.has(node.tagName)
}

function blockOf(node: PageNode): PageNode {
  let current = node
  while (!isBlock(current) && current.parent) current = current.parent
  return current
}

function isReadable(block: PageNode): boolean {
  for (let node: PageNode | null = block; node; node = node.parent) if (isUnreadable(node)) return false
  return true
}

/** Only sees what the markup says. Elements hidden by a stylesheet still count as readable. */
export function isUnreadable(node: PageNode): boolean {
  return node.type === 'element' && (UNREADABLE_TAGS.has(node.tagName) || isHidden(node))
}

export function isHidden({ tagName, attributes, state }: PageNode): boolean {
  if ('hidden' in attributes) return true
  if (tagName === 'dialog' && !('open' in attributes)) return true
  if ('popover' in attributes && state?.layer !== 'popover') return true
  return /display:\s*none|visibility:\s*hidden/.test(attributes.style ?? '')
}
