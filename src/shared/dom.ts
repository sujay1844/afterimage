export type Root = Document | ShadowRoot

// A page can contain several frames, each with its own DOM classes, so instanceof is unreliable here.
export function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE
}

export function isDocument(node: Node): node is Document {
  return node.nodeType === Node.DOCUMENT_NODE
}

export function isShadowRoot(node: Node): node is ShadowRoot {
  return node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node
}

export function isTag<Tag extends keyof HTMLElementTagNameMap>(
  element: Element,
  tag: Tag,
): element is HTMLElementTagNameMap[Tag] {
  return element.localName === tag
}

/** Null for elements that are where the layout puts them, undefined for ones that never leave it. */
export function layerOf(element: Element): 'modal' | 'popover' | null | undefined {
  if (isTag(element, 'dialog') && element.matches(':modal')) return 'modal'
  if (element.matches('[popover]')) return element.matches(':popover-open') ? 'popover' : null
  return isTag(element, 'dialog') ? null : undefined
}

/** Like parentNode, but steps out of shadow roots and frames. */
export function parentAcrossRoots(node: Node): Node | null {
  if (node.parentNode) return node.parentNode
  if (isShadowRoot(node)) return node.host
  return isDocument(node) ? (node.defaultView?.frameElement ?? null) : null
}

/** Visits a subtree, including the shadow roots and frame documents inside it. */
export function walk(node: Node, rootOf: (element: Element) => Root | null, visit: (node: Node) => void): void {
  visit(node)
  const root = isElement(node) ? rootOf(node) : null
  if (root) walk(root, rootOf, visit)
  for (let child = node.firstChild; child; child = child.nextSibling) walk(child, rootOf, visit)
}

/** Null for frames from another origin. */
export function frameDocument(element: Element): Document | null {
  return isTag(element, 'iframe') ? element.contentDocument : null
}
