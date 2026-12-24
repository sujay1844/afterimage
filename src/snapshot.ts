import type { Mirror } from './mirror'
import type { ElementState, SerializedChild, SerializedDocument } from './types'

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'
const URL_ATTRIBUTES = new Set(['src', 'href', 'poster'])
const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/g
const NEVER_VISIBLE = new Set(['script', 'noscript'])

/** Serializes a live document into a JSON-safe tree and registers every node in the mirror. */
export function snapshot(source: Document, mirror: Mirror): SerializedDocument {
  return { type: 'document', id: mirror.ensureId(source), childNodes: serializeChildren(source, mirror) }
}

function serializeChildren(parent: Node, mirror: Mirror): SerializedChild[] {
  return Array.from(parent.childNodes, (child) => serializeNode(child, mirror))
}

export function serializeNode(node: Node, mirror: Mirror): SerializedChild {
  const id = mirror.ensureId(node)

  if (isElement(node)) {
    return {
      type: 'element',
      id,
      tagName: node.localName,
      namespace: node.namespaceURI === HTML_NAMESPACE ? undefined : node.namespaceURI!,
      attributes: readAttributes(node),
      childNodes: serializeChildren(node, mirror),
      state: readState(node),
      css: readCss(node),
    }
  }
  if (isDoctype(node)) {
    return { type: 'doctype', id, name: node.name, publicId: node.publicId, systemId: node.systemId }
  }
  if (node.nodeType === Node.TEXT_NODE) {
    return { type: 'text', id, text: readText(node) }
  }
  return { type: 'comment', id, text: node.nodeValue ?? '' }
}

export function readText(node: Node): string {
  const parentTag = node.parentElement?.localName ?? ''
  if (NEVER_VISIBLE.has(parentTag)) return ''
  return parentTag === 'style' ? toAbsoluteCss(node.nodeValue!, node.baseURI) : node.nodeValue!
}

function readAttributes(element: Element): Record<string, string> {
  return Object.fromEntries(Array.from(element.attributes, ({ name }) => [name, readAttribute(element, name)!]))
}

export function readAttribute(element: Element, name: string): string | null {
  const value = element.getAttribute(name)
  if (value === null) return null
  if (URL_ATTRIBUTES.has(name)) return toAbsoluteUrl(value, element.baseURI)
  return name === 'style' ? toAbsoluteCss(value, element.baseURI) : value
}

function toAbsoluteUrl(value: string, base: string): string {
  if (!value || value.startsWith('#') || value.startsWith('data:')) return value
  return URL.parse(value, base)?.href ?? value
}

export function toAbsoluteCss(css: string, base: string): string {
  return css.replace(CSS_URL, (_match, quote, url) => `url(${quote}${toAbsoluteUrl(url, base)}${quote})`)
}

export function readState(element: Element): ElementState | undefined {
  if (isTag(element, 'textarea')) return { value: element.value }
  if (isTag(element, 'option')) return { selected: element.selected }
  if (!isTag(element, 'input') || element.type === 'file') return undefined
  if (element.type === 'checkbox' || element.type === 'radio') return { checked: element.checked }
  return { value: element.value }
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

// The page may belong to another frame, which has its own DOM classes, so instanceof is unreliable here.
export function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE
}

function isDoctype(node: Node): node is DocumentType {
  return node.nodeType === Node.DOCUMENT_TYPE_NODE
}

export function isTag<Tag extends keyof HTMLElementTagNameMap>(
  element: Element,
  tag: Tag,
): element is HTMLElementTagNameMap[Tag] {
  return element.localName === tag
}
