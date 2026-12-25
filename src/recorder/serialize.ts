import { frameDocument, isDocument, isElement, isTag, layerOf, type Root, walk } from '../shared/dom.ts'
import { Mirror } from '../shared/mirror.ts'
import type {
  ConstructedSheet,
  ElementState,
  SerializedChild,
  SerializedDocument,
  SerializedElement,
  SerializedRoot,
} from '../shared/types.ts'
import { CSS_URL, Privacy, type PrivacyOptions, redactUrl } from './privacy.ts'

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'
const URL_ATTRIBUTES = new Set(['src', 'href', 'poster'])
/** Addresses that only matter when they are followed, so hiding a part of them changes nothing on the page. */
const LINK_ATTRIBUTES = new Set(['action', 'formaction'])
const NEVER_VISIBLE = new Set(['script', 'noscript'])

/** Turns live DOM nodes into JSON-safe data, and remembers which ones the player already has. */
export class Serializer {
  readonly mirror: Mirror
  readonly privacy: Privacy
  private readonly sheetIds = new WeakMap<CSSStyleSheet, number>()
  private readonly closedRoots = new WeakMap<Element, ShadowRoot>()
  /** Elements that were sent as an empty box. */
  private readonly placeholders = new WeakSet<Element>()
  /** A frame loses its document as soon as it is removed, so we have to remember it. */
  private readonly frameDocuments = new WeakMap<Element, Document>()
  private newSheets: ConstructedSheet[] = []
  private nextSheetId = 1

  /** Called for every shadow root and frame document that becomes part of the recording. */
  onRoot: (root: Root) => void = () => {}

  constructor(mirror = new Mirror(), options?: PrivacyOptions) {
    this.mirror = mirror
    this.privacy = new Privacy(options)
  }

  document(source: Document): SerializedDocument {
    return this.root(source, this.privacy.isInsideMask(source)) as SerializedDocument
  }

  node(node: Node): SerializedChild {
    return this.child(node, this.privacy.isInsideMask(node))
  }

  root(root: Root, isMasked = this.privacy.isInsideMask(root)): SerializedRoot {
    const serialized: SerializedRoot = {
      type: isDocument(root) ? 'document' : 'shadow',
      id: this.mirror.ensureId(root),
      childNodes: this.children(root, isMasked),
      adopted: this.adopted(root),
    }
    const frame = isDocument(root) && root.defaultView?.frameElement
    if (frame) this.frameDocuments.set(frame, root)
    this.onRoot(root)
    return serialized
  }

  rememberClosedRoot(host: Element, root: ShadowRoot): void {
    this.closedRoots.set(host, root)
  }

  /** The document that was last recorded for a frame. */
  frameDocument(frame: Element): Document | undefined {
    return this.frameDocuments.get(frame)
  }

  /** Whether the element has started or stopped being blocked since it was sent. */
  isOutdated(element: Element): boolean {
    return this.placeholders.has(element) !== this.privacy.isBlocked(element)
  }

  rootOf = (element: Element): Root | null =>
    element.shadowRoot ?? this.closedRoots.get(element) ?? frameDocument(element)

  /** Drops a removed subtree, so that its nodes are sent in full if they ever come back. */
  forget(node: Node, onForget?: (node: Node) => void): void {
    walk(node, (element) => this.frameDocuments.get(element) ?? this.rootOf(element), (removed) => {
      this.mirror.delete(removed)
      onForget?.(removed)
    })
  }

  text(node: Node, isMasked = this.privacy.isInsideMask(node)): string {
    const parent = node.parentElement
    if (NEVER_VISIBLE.has(parent?.localName ?? '')) return ''
    if (parent && isTag(parent, 'style')) return toAbsoluteCss(node.nodeValue!, node.baseURI)
    return this.privacy.text(node.nodeValue!, parent, isMasked)
  }

  attribute(element: Element, name: string, isMasked = this.privacy.isInsideMask(element)): string | null {
    const value = element.getAttribute(name)
    if (value === null) return null
    const visible = this.privacy.attribute(element, name, value, isMasked)
    if (name === 'style') return toAbsoluteCss(visible, element.baseURI)
    const isLink = LINK_ATTRIBUTES.has(name) || (name.endsWith('href') && ['a', 'area'].includes(element.localName))
    if (isLink) return visible && redactUrl(visible, element.baseURI)
    return URL_ATTRIBUTES.has(name) ? toAbsoluteUrl(visible, element.baseURI) : visible
  }

  state(element: Element, isMasked = this.privacy.isInsideMask(element)): ElementState | undefined {
    if (isTag(element, 'option')) return { selected: element.selected }
    if (isTag(element, 'select')) return element.selectedIndex === -1 && !element.multiple ? { selected: false } : undefined
    if (isTag(element, 'textarea')) return { value: this.privacy.fieldValue(element, element.value, isMasked) }
    if (!isTag(element, 'input')) {
      const layer = layerOf(element)
      return layer === undefined ? undefined : { layer }
    }
    if (element.type === 'file') return undefined
    if (element.type === 'checkbox' || element.type === 'radio') return { checked: element.checked }
    return { value: this.privacy.fieldValue(element, element.value, isMasked) }
  }

  adopted(root: Root): number[] | undefined {
    if (!root.adoptedStyleSheets?.length) return undefined
    return Array.from(root.adoptedStyleSheets, (sheet) => this.sheetId(sheet) ?? this.addSheet(sheet))
  }

  sheetId(sheet: CSSStyleSheet): number | undefined {
    return this.sheetIds.get(sheet)
  }

  /** Returns the constructed stylesheets that have come into use since the last call, and the ones that changed. */
  takeSheets(changed: Iterable<CSSStyleSheet> = []): ConstructedSheet[] {
    const sheets = new Map(this.newSheets.map((sheet) => [sheet.id, sheet]))
    this.newSheets = []
    for (const sheet of changed) {
      const id = this.sheetId(sheet)
      if (id !== undefined) sheets.set(id, { id, css: toCssText(sheet) })
    }
    return [...sheets.values()]
  }

  private addSheet(sheet: CSSStyleSheet): number {
    const id = this.nextSheetId++
    this.sheetIds.set(sheet, id)
    this.newSheets.push({ id, css: toCssText(sheet) })
    return id
  }

  private children(parent: Node, isMasked: boolean): SerializedChild[] {
    return Array.from(parent.childNodes, (child) => this.child(child, isMasked))
  }

  private child(node: Node, isMasked: boolean): SerializedChild {
    if (isElement(node)) return this.element(node, isMasked)

    const id = this.mirror.ensureId(node)
    if (node.nodeType === Node.DOCUMENT_TYPE_NODE) {
      const { name, publicId, systemId } = node as DocumentType
      return { type: 'doctype', id, name, publicId, systemId }
    }
    if (node.nodeType === Node.TEXT_NODE) return { type: 'text', id, text: this.text(node, isMasked) }
    return { type: 'comment', id, text: isMasked ? '' : (node.nodeValue ?? '') }
  }

  private element(element: Element, isParentMasked: boolean): SerializedElement {
    const id = this.mirror.ensureId(element)
    if (this.privacy.isBlocked(element)) {
      this.placeholders.add(element)
      return { ...placeholder(element), id }
    }
    this.placeholders.delete(element)

    const isMasked = isParentMasked || this.privacy.startsMask(element)
    const areContentsMasked = isMasked || this.privacy.hidesContents(element)
    const root = this.rootOf(element)
    return {
      type: 'element',
      id,
      tagName: element.localName,
      namespace: element.namespaceURI === HTML_NAMESPACE ? undefined : element.namespaceURI!,
      attributes: Object.fromEntries(
        Array.from(element.attributes, ({ name }) => [name, this.attribute(element, name, isMasked)!]),
      ),
      childNodes: this.children(element, areContentsMasked),
      state: this.state(element, isMasked),
      css: readCss(element),
      root: root ? this.root(root, areContentsMasked) : undefined,
    }
  }
}

/** Serializes a live document into a JSON-safe tree and registers every node in the mirror. */
export function snapshot(source: Document, mirror: Mirror, options?: PrivacyOptions): SerializedDocument {
  return new Serializer(mirror, options).document(source)
}

function placeholder(element: Element): Omit<SerializedElement, 'id'> {
  const { width, height } = element.getBoundingClientRect()
  const { display, margin } = element.ownerDocument.defaultView!.getComputedStyle(element)
  const outer = display === 'inline' ? 'inline-block' : display
  const style = `display:${outer};margin:${margin};width:${width}px;height:${height}px;box-sizing:border-box`
  return {
    type: 'element',
    tagName: 'div',
    attributes: { 'data-replay-blocked': '', style: `${style};background:#8883;border-radius:4px` },
    childNodes: [],
  }
}

function toAbsoluteUrl(value: string, base: string): string {
  if (!value || value.startsWith('#') || value.startsWith('data:')) return value
  return URL.parse(value, base)?.href ?? value
}

export function toAbsoluteCss(css: string, base: string): string {
  return css.replace(CSS_URL, (_match, quote, url) => `url(${quote}${toAbsoluteUrl(url, base)}${quote})`)
}

/** Copies the rules of a linked stylesheet, or of a <style> that JavaScript has changed since it was parsed. */
export function readCss(element: Element): string | undefined {
  if (!isTag(element, 'link') && !isTag(element, 'style')) return undefined
  if (!element.sheet || !isReadable(element.sheet)) return undefined

  const live = toCssText(element.sheet)
  if (isTag(element, 'link')) return toAbsoluteCss(live, element.href)

  const fromText = new CSSStyleSheet()
  fromText.replaceSync(element.textContent)
  return live === toCssText(fromText) ? undefined : toAbsoluteCss(live, element.baseURI)
}

/** The rules exactly as the browser counts them, which leaves out those it does not understand. */
export function readRules(element: Element): string | undefined {
  const sheet = isTag(element, 'link') || isTag(element, 'style') ? element.sheet : null
  if (!sheet || !isReadable(sheet)) return undefined
  return toAbsoluteCss(toCssText(sheet), sheet.href ?? element.baseURI)
}

/** Cross-origin stylesheets loaded without CORS throw when read, and there is no other way to detect them. */
function isReadable(sheet: CSSStyleSheet): boolean {
  try {
    return Boolean(sheet.cssRules)
  } catch {
    return false
  }
}

function toCssText(sheet: CSSStyleSheet): string {
  return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
}
