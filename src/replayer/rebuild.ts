import { frameDocument, isElement, isTag, layerOf, type Root, walk } from '../shared/dom.ts'
import type { Mirror } from '../shared/mirror.ts'
import type {
  ConstructedSheet,
  ElementState,
  SerializedChild,
  SerializedDoctype,
  SerializedDocument,
  SerializedElement,
  SerializedRoot,
} from '../shared/types.ts'

const STATE_KEYS = ['value', 'checked', 'selected'] as const
/** Lets the player show these states where the recorded user caused them, by setting an attribute. */
const USER_STATE = /(?<!\\):(hover|focus-visible|focus-within|focus)\b/g
/** The recording says where everything was scrolled to, so the browser must not add ideas of its own. */
const PLAYER_CSS = `
  * { overflow-anchor: none !important; scroll-behavior: auto !important }
  noscript { display: none !important }
`
const PLAYER_SHEET = -1
/** Set on stylesheets that are turned off, to the media they are for. */
const RECORDED_MEDIA = 'replayMedia'
/** Attributes that would make the replay load or run something, instead of showing what was recorded. */
const FRAME_ATTRIBUTES = new Set(['src', 'srcdoc', 'sandbox', 'allow', 'csp'])

/** Builds a replayed page out of serialized nodes, and keeps what those nodes refer to. */
export class PageBuilder {
  readonly target: Document
  readonly mirror: Mirror
  private readonly css = new Map<number, string>()
  private readonly sheets = new Map<string, CSSStyleSheet>()
  private pendingLayers: { element: Element; layer: ElementState['layer'] }[] = []
  /** A frame loses its document as soon as it is removed. */
  private readonly frameDocuments = new WeakMap<Element, Document>()
  private pendingFrames: { host: Element; root: SerializedDocument }[] = []

  constructor(target: Document, mirror: Mirror) {
    this.target = target
    this.mirror = mirror
  }

  /** Replaces the page's contents, registering nodes under their original ids. */
  rebuild(serialized: SerializedDocument, sheets: ConstructedSheet[] = []): void {
    this.css.clear()
    this.sheets.clear()
    this.pendingFrames = []
    this.pendingLayers = []
    this.setSheets([{ id: PLAYER_SHEET, css: PLAYER_CSS }, ...sheets])
    this.fillDocument(this.target, serialized)
  }

  build(serialized: SerializedChild, document: Document): Node {
    const node = this.create(serialized, document)
    this.mirror.set(node, serialized.id)
    return node
  }

  attachRoot(host: Element, root: SerializedRoot): void {
    if (root.type === 'document') {
      this.pendingFrames.push({ host, root })
      return
    }
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    this.mirror.set(shadow, root.id)
    shadow.replaceChildren()
    for (const child of root.childNodes) shadow.append(this.build(child, host.ownerDocument))
    this.adopt(shadow, root.adopted ?? [])
  }

  /** Frames only have a document, and dialogs can only be opened, once they are part of the page. */
  finish(): void {
    while (this.pendingFrames.length > 0) {
      const { host, root } = this.pendingFrames.shift()!
      const document = frameDocument(host)
      if (!document) continue
      this.frameDocuments.set(host, document)
      this.fillDocument(document, root)
    }
    for (const { element, layer } of this.pendingLayers.splice(0)) writeLayer(element, layer)
  }

  setSheets(sheets: ConstructedSheet[]): void {
    for (const { id, css } of sheets) {
      this.css.set(id, css)
      for (const [key, sheet] of this.sheets) if (key.startsWith(`${id}:`)) sheet.replaceSync(rewriteCss(css))
    }
  }

  adopt(root: Root, ids: number[]): void {
    const document = 'host' in root ? root.ownerDocument : root
    root.adoptedStyleSheets = [PLAYER_SHEET, ...ids].flatMap((id) => this.sheetFor(id, document) ?? [])
  }

  /** Drops a removed subtree from the mirror. */
  forget(node: Node): void {
    walk(node, (element) => element.shadowRoot ?? this.frameDocuments.get(element) ?? null, (removed) => this.mirror.delete(removed))
  }

  private fillDocument(document: Document, serialized: SerializedDocument): void {
    // The browser picks standards or quirks mode while parsing, so the doctype has to go through the parser.
    const doctype = serialized.childNodes.find((child) => child.type === 'doctype')
    document.open()
    document.write(doctype ? toDoctypeHtml(doctype) : '')
    document.close()
    document.replaceChildren()

    this.mirror.set(document, serialized.id)
    for (const child of serialized.childNodes) document.append(this.build(child, document))
    this.adopt(document, serialized.adopted ?? [])
    this.finish()
  }

  /** A constructed stylesheet can only be used in the document that created it. */
  private sheetFor(id: number, document: Document): CSSStyleSheet | undefined {
    const css = this.css.get(id)
    const view = document.defaultView
    if (css === undefined || !view) return undefined

    const key = `${id}:${this.mirror.getId(document)}`
    const existing = this.sheets.get(key)
    if (existing) return existing
    const sheet = new view.CSSStyleSheet()
    sheet.replaceSync(rewriteCss(css))
    this.sheets.set(key, sheet)
    return sheet
  }

  private create(serialized: SerializedChild, document: Document): Node {
    switch (serialized.type) {
      case 'element':
        return this.element(serialized, document)
      case 'text':
        return document.createTextNode(serialized.text)
      case 'comment':
        return document.createComment(serialized.text)
      case 'doctype':
        return document.implementation.createDocumentType(serialized.name, serialized.publicId, serialized.systemId)
    }
  }

  private element(serialized: SerializedElement, document: Document): Element {
    const { namespace, attributes, childNodes, state, css, root } = serialized
    const tagName = css === undefined ? serialized.tagName : 'style'
    const element = namespace ? document.createElementNS(namespace, tagName) : document.createElement(tagName)

    // Browsers only run scripts whose type is JavaScript.
    if (element.localName === 'script') element.setAttribute('type', 'text/plain')
    for (const [name, value] of Object.entries(attributes)) writeAttribute(element, name, value)

    for (const child of childNodes) element.append(this.build(child, document))
    if (css !== undefined) element.replaceChildren(rewriteCss(css))
    else if (isTag(element, 'style')) element.replaceChildren(...rewriteStyleText(element))
    if (root) this.attachRoot(element, root)
    if (state) writeState(element, state)
    if (state?.layer) this.pendingLayers.push({ element, layer: state.layer })
    return element
  }
}

export function rewriteCss(css: string): string {
  return css.replace(USER_STATE, ':is(:$1,[data-replay-$1])')
}

/** Leaves the text nodes in place when there is nothing to rewrite. */
function rewriteStyleText(style: HTMLStyleElement): (Node | string)[] {
  const css = rewriteCss(style.textContent)
  return css === style.textContent ? [...style.childNodes] : [css]
}

function toDoctypeHtml({ name, publicId, systemId }: SerializedDoctype): string {
  const quoted = [publicId, systemId].map((id) => `"${id.replace(/[<>"]/g, '')}"`)
  const ids = publicId ? ` PUBLIC ${quoted.join(' ')}` : systemId ? ` SYSTEM ${quoted[1]}` : ''
  return `<!DOCTYPE ${name.replace(/[<>"]/g, '')}${ids}>`
}

export function writeAttribute(element: Element, name: string, value: string | null): void {
  if (!isHarmless(element, name.toLowerCase(), value)) return
  if (isTag(element, 'style') && name === 'disabled') return disableStyle(element, value !== null)
  if (isTag(element, 'style') && name === 'media' && RECORDED_MEDIA in element.dataset) name = 'data-replay-media'
  if (value === null) element.removeAttribute(name)
  else if (name.startsWith('xlink:')) element.setAttributeNS('http://www.w3.org/1999/xlink', name, value)
  else element.setAttribute(name, value)
}

/** Linked stylesheets are replayed as <style>, where the browser ignores the disabled attribute. */
function disableStyle(style: HTMLStyleElement, isDisabled: boolean): void {
  if (isDisabled === RECORDED_MEDIA in style.dataset) return
  if (isDisabled) {
    style.dataset[RECORDED_MEDIA] = style.media
    style.media = 'not all'
    return
  }
  style.media = style.dataset[RECORDED_MEDIA]!
  delete style.dataset[RECORDED_MEDIA]
}

function isHarmless(element: Element, name: string, value: string | null): boolean {
  // The recorded site would learn the address of the dashboard.
  if (name.startsWith('on') || name === 'referrerpolicy') return false
  if (element.localName === 'script') return name !== 'type' && name !== 'src'
  if (element.localName === 'iframe') return !FRAME_ATTRIBUTES.has(name)
  // Stylesheets are the only links that matter here. Preloads would download files for nothing.
  if (element.localName === 'link' && name === 'rel') return /\bstylesheet\b/i.test(value ?? '')
  return true
}

export function writeState(element: Element, state: ElementState): void {
  if (isTag(element, 'select') && state.selected === false) element.selectedIndex = -1
  for (const key of STATE_KEYS) {
    if (state[key] !== undefined) Object.assign(element, { [key]: state[key] })
  }
}

export function writeLayer(element: Element, layer: ElementState['layer']): void {
  if (!element.isConnected || layer === undefined || layer === (layerOf(element) ?? null)) return
  const focused = document.activeElement as HTMLElement | null
  if (isTag(element, 'dialog') && layer === 'modal') {
    element.removeAttribute('open')
    element.showModal()
  } else if (isTag(element, 'dialog') && element.matches(':modal')) {
    // The recording has already removed the attribute, and without it close() does nothing.
    const isOpen = element.open
    element.open = true
    element.close()
    element.open = isOpen
  } else if (element.hasAttribute('popover')) {
    ;(element as HTMLElement).togglePopover(layer === 'popover')
  }
  // Opening a dialog moves the focus into it, away from whoever is watching.
  if (document.activeElement !== focused) focused?.focus()
}

export function getElement(id: number, mirror: Mirror): Element | undefined {
  const node = mirror.getNode(id)
  return node && isElement(node) ? node : undefined
}
