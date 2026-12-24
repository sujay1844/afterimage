import type { Marker } from '../shared/protocol.ts'
import type { RecordedEvent } from '../shared/types.ts'
import type { PageNode, VirtualPage } from './page.ts'
import { fullTextOf } from './text.ts'

const RAGE_CLICKS = 3
const RAGE_GAP = 700
const RAGE_DISTANCE = 30
const DEAD_AFTER = 1500
const IDLE_AFTER = 5000
const INTERACTIVE_TAGS = new Set(['button', 'a', 'summary'])
export const INTERACTIVE_ROLES = new Set(
  'button link tab menuitem menuitemcheckbox menuitemradio switch checkbox radio option treeitem combobox'.split(' '),
)
const USER_EVENTS = new Set<RecordedEvent['type']>(['mouse', 'click', 'input', 'scroll', 'key', 'focus'])
/** What counts as the page reacting to a click. */
const REACTIONS = new Set<RecordedEvent['type']>(['mutation', 'input', 'scroll', 'navigate', 'snapshot', 'request', 'rule'])

type Click = { at: number; x: number; y: number; id: number; label: string; count: number; isInteractive: boolean }

/** Watches the event stream for signs of trouble, and measures how active the user was. */
export class Insights {
  activeMs = 0
  clickCount = 0
  private lastUserEvent = 0
  private lastClick: Click | null = null
  private unanswered: Click | null = null
  private readonly emit: (marker: Marker) => void

  constructor(emit: (marker: Marker) => void) {
    this.emit = emit
  }

  /** Returns whether the event was something the user did. */
  update(event: RecordedEvent, page: VirtualPage): boolean {
    const { timestamp: at } = event
    this.settle(at)
    if (REACTIONS.has(event.type)) this.unanswered = null
    const isUserEvent = USER_EVENTS.has(event.type) && !(event.type === 'click' && event.byPage)
    if (isUserEvent) {
      if (this.lastUserEvent) this.activeMs += Math.min(at - this.lastUserEvent, IDLE_AFTER)
      this.lastUserEvent = at
    }

    if (event.type === 'click' && !event.byPage) this.click(event.id, event.x, event.y, at, page)
    const label = describe(event)
    if (label) this.emit({ at, ...label })
    return isUserEvent
  }

  /** Reports a click that got no reaction in time. */
  settle(now: number): void {
    const click = this.unanswered
    if (!click || now - click.at < DEAD_AFTER) return
    this.unanswered = null
    if (click.isInteractive) this.emit({ at: click.at, kind: 'dead', label: click.label })
  }

  private click(id: number, x: number, y: number, at: number, page: VirtualPage): void {
    const target = interactiveAncestor(page.get(id))
    const previous = this.lastClick
    const isRepeat =
      previous && at - previous.at <= RAGE_GAP && Math.hypot(x - previous.x, y - previous.y) <= RAGE_DISTANCE
    const label = labelOf(target ?? page.get(id))
    const click = { at, x, y, id, label, count: isRepeat ? previous.count + 1 : 1, isInteractive: target !== null }

    this.clickCount++
    this.lastClick = click
    this.unanswered ??= click
    if (click.count === RAGE_CLICKS) this.emit({ at, kind: 'rage', label })
  }
}

function describe(event: RecordedEvent): Pick<Marker, 'kind' | 'label'> | null {
  switch (event.type) {
    case 'error':
      return { kind: 'error', label: event.message }
    case 'console':
      return event.level === 'error' ? { kind: 'console', label: event.text } : null
    case 'request': {
      const hasFailed = event.status === 0 || event.status >= 400
      const label = `${event.method} ${pathOf(event.url)} ${event.status || 'failed'}`
      return hasFailed ? { kind: 'request', label } : null
    }
    case 'navigate':
      return { kind: 'navigate', label: pathOf(event.url) }
    default:
      return null
  }
}

function interactiveAncestor(node: PageNode | undefined): PageNode | null {
  for (let current = node ?? null; current; current = current.parent) {
    if (INTERACTIVE_TAGS.has(current.tagName) || INTERACTIVE_ROLES.has(current.attributes.role ?? '')) return current
  }
  return null
}

export function labelOf(node: PageNode | undefined): string {
  if (!node) return 'Unknown element'
  const text = node.attributes['aria-label'] || fullTextOf(node)
  return text.slice(0, 80) || `<${node.tagName || node.type}>`
}

function pathOf(url: string): string {
  const parsed = URL.parse(url)
  return parsed ? parsed.pathname + parsed.search : url
}
