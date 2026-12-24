import { applyEvent, scrollTo } from '../replayer/apply.ts'
import { getElement, PageBuilder } from '../replayer/rebuild.ts'
import { frameDocument, isElement, parentAcrossRoots } from '../shared/dom.ts'
import { Mirror } from '../shared/mirror.ts'
import type { RecordedEvent, SnapshotEvent } from '../shared/types.ts'
import css from './stage.css?inline'

/** How long a new page may take to load images and fonts before it is shown anyway. */
const MAX_LOAD_TIME = 300
const CURSOR = `<svg viewBox="0 0 24 24" width="28" height="28"><path d="M5 2.5v17l4.6-4.4 3 6.6 3-1.4-3-6.4h6.6z"/></svg>`

type Scene = {
  frame: HTMLIFrameElement
  page: PageBuilder
  /** The latest offset of everything that has been scrolled. */
  scroll: Map<number, [x: number, y: number]>
}

/** Shows one moment of a session: the page, scaled to fit, with the user's cursor on top. */
export class Stage {
  private readonly container: HTMLElement
  private readonly viewport = document.createElement('div')
  private readonly cursor = document.createElement('div')
  private readonly observer = new ResizeObserver(() => this.fit())
  private scene: Scene | null = null
  private width = 0
  private height = 0
  private scale = 1
  private pointer: { x: number; y: number } | null = null
  private isPointerStale = false

  constructor(container: HTMLElement) {
    this.container = container
    const root = container.shadowRoot ?? container.attachShadow({ mode: 'open' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [sheet]
    this.viewport.className = 'viewport'
    this.cursor.className = 'cursor'
    this.cursor.innerHTML = CURSOR
    this.cursor.hidden = true
    this.viewport.append(this.cursor)
    root.replaceChildren(this.viewport)
    this.observer.observe(container)
  }

  /** The replayed document. */
  get document(): Document | null {
    return this.scene?.frame.contentDocument ?? null
  }

  get page(): PageBuilder | null {
    return this.scene?.page ?? null
  }

  /** Builds a page behind the current one, and swaps them once it can be shown without flickering. */
  show(snapshot: SnapshotEvent): void {
    // On top is the page that can be seen, and below it the ones that are still loading. Of those, one is enough.
    const waiting = [...this.viewport.querySelectorAll('iframe')].slice(0, -2)
    for (const frame of waiting) frame.remove()
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-same-origin')
    frame.tabIndex = -1
    frame.title = 'Recorded page'
    this.viewport.prepend(frame)

    const scene: Scene = {
      frame,
      page: new PageBuilder(frame.contentDocument!, new Mirror()),
      scroll: new Map(Object.entries(snapshot.scroll).map(([id, offset]) => [Number(id), offset])),
    }
    this.scene = scene
    this.resize(snapshot.width, snapshot.height)
    applyEvent(snapshot, scene.page)
    this.focus(snapshot.focus ?? null)
    this.isPointerStale = true
    // Something that was scrolled may only become tall enough once its images have loaded.
    frame.contentDocument!.addEventListener('load', () => restoreScroll(scene), true)

    void whenLoaded(frame.contentDocument!).then(() => {
      restoreScroll(scene)
      while (frame.nextElementSibling?.localName === 'iframe') frame.nextElementSibling.remove()
    })
  }

  apply(event: RecordedEvent): void {
    if (event.type === 'snapshot') return this.show(event)
    if (event.type === 'resize') return this.resize(event.width, event.height)
    if (event.type === 'click') return this.ripple(event.x, event.y)
    if (event.type === 'focus') return this.focus(event.id)
    if (!this.scene) return
    if (event.type === 'scroll') this.scene.scroll.set(event.id, [event.x, event.y])
    if (event.type === 'mutation' && event.removes) forgetScroll(this.scene, event.removes)
    applyEvent(event, this.scene.page)
    if (event.type === 'mutation' || event.type === 'scroll') this.isPointerStale = true
  }

  movePointer(point: { x: number; y: number } | null): void {
    const hasMoved = point?.x !== this.pointer?.x || point?.y !== this.pointer?.y
    if (!hasMoved && !this.isPointerStale) return
    this.pointer = point
    this.isPointerStale = false
    this.cursor.hidden = point === null
    if (point) this.cursor.style.translate = `${point.x}px ${point.y}px`
    if (this.document) markChain(this.document, 'data-replay-hover', point && elementAt(this.document, point.x, point.y))
  }

  focus(id: number | null): void {
    const { scene } = this
    if (!scene) return
    const element = id === null ? null : (getElement(id, scene.page.mirror) ?? null)
    const document = scene.frame.contentDocument!
    for (const name of ['data-replay-focus', 'data-replay-focus-visible']) markOnly(document, name, element)
    markChain(document, 'data-replay-focus-within', element)
  }

  /** Outlines a node for a moment, scrolling it into view if the user had it off screen. */
  highlight(id: number): void {
    if (!this.scene) return
    const { page, scroll, frame } = this.scene
    const node = page.mirror.getNode(id)
    const element = node && (isElement(node) ? node : node.parentElement)
    const document = frame.contentDocument!
    if (!element || element.getBoundingClientRect().width === 0) return
    const { top, bottom } = element.getBoundingClientRect()
    if (bottom < 0 || top > this.height) {
      const { scrollLeft, scrollTop } = document.scrollingElement!
      const offset: [number, number] = [scrollLeft, scrollTop + top - this.height / 2]
      scroll.set(page.mirror.getId(document)!, offset)
      restoreScroll(this.scene)
    }
    const box = element.getBoundingClientRect()
    const marker = this.addMarker('highlight')
    Object.assign(marker.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    })
  }

  destroy(): void {
    this.observer.disconnect()
    this.container.shadowRoot?.replaceChildren()
  }

  private ripple(x: number, y: number): void {
    const marker = this.addMarker('ripple')
    marker.style.left = `${x}px`
    marker.style.top = `${y}px`
  }

  private addMarker(className: string): HTMLElement {
    const marker = document.createElement('div')
    marker.className = className
    marker.addEventListener('animationend', () => marker.remove())
    this.viewport.append(marker)
    return marker
  }

  private resize(width: number, height: number): void {
    this.width = width
    this.height = height
    this.viewport.style.width = `${width}px`
    this.viewport.style.height = `${height}px`
    this.fit()
  }

  private fit(): void {
    const { clientWidth, clientHeight } = this.container
    this.scale = Math.min(clientWidth / this.width, clientHeight / this.height) || 1
    this.viewport.style.scale = String(this.scale)
    this.viewport.style.left = `${(clientWidth - this.width * this.scale) / 2}px`
    this.viewport.style.top = `${(clientHeight - this.height * this.scale) / 2}px`
    this.cursor.style.scale = String(1 / this.scale)
  }
}

function restoreScroll({ page, scroll }: Scene): void {
  for (const [id, [x, y]] of scroll) scrollTo(id, x, y, page)
}

/** Browsers forget where an element was scrolled to when it is moved. */
function forgetScroll({ page, scroll }: Scene, removes: number[]): void {
  if (scroll.size === 0) return
  const removed = removes.map((id) => page.mirror.getNode(id))
  for (const id of scroll.keys()) {
    const node = page.mirror.getNode(id)
    if (!node || removed.some((ancestor) => ancestor?.contains(node))) scroll.delete(id)
  }
}

async function whenLoaded(document: Document): Promise<void> {
  const timeout = new Promise((resolve) => setTimeout(resolve, MAX_LOAD_TIME))
  const height = document.defaultView!.innerHeight
  const visible = [...document.images].filter((image) => !image.complete && image.getBoundingClientRect().top < height)
  const images = visible.map((image) => new Promise((resolve) => image.addEventListener('load', resolve)))
  await Promise.race([timeout, Promise.all([document.fonts.ready, ...images])])
}

/** Looks into shadow roots and frames as well. */
function elementAt(root: DocumentOrShadowRoot, x: number, y: number): Element | null {
  const element = root.elementFromPoint(x, y)
  // A shadow root answers with its own host when none of its contents are there.
  if (!element || ('host' in root && element === root.host)) return element
  const inner = frameDocument(element)
  if (inner) {
    const box = element.getBoundingClientRect()
    return elementAt(inner, x - box.left, y - box.top) ?? element
  }
  const { shadowRoot } = element
  return (shadowRoot && elementAt(shadowRoot, x, y)) ?? element
}

const marked = new WeakMap<Document, Map<string, Element[]>>()

/** Gives exactly these elements an attribute, and takes it away from the ones that had it before. */
function mark(document: Document, name: string, elements: Element[]): void {
  const byName = marked.get(document) ?? new Map<string, Element[]>()
  marked.set(document, byName)
  for (const element of byName.get(name) ?? []) if (!elements.includes(element)) element.removeAttribute(name)
  for (const element of elements) if (!element.hasAttribute(name)) element.setAttribute(name, '')
  byName.set(name, elements)
}

function markOnly(document: Document, name: string, element: Element | null): void {
  mark(document, name, element ? [element] : [])
}

function markChain(document: Document, name: string, element: Element | null): void {
  const chain: Element[] = []
  for (let node: Node | null = element; node && chain.at(-1) !== document.documentElement; node = parentAcrossRoots(node)) {
    if (isElement(node)) chain.push(node)
  }
  mark(document, name, chain)
}
