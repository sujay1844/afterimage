import type { Mirror } from './mirror'
import type { ElementState, SerializedChild, SerializedDoctype, SerializedDocument, SerializedElement } from './types'

const STATE_KEYS = ['value', 'checked', 'selected'] as const

/** Replaces the target document's contents with the snapshot, registering nodes under their original ids. */
export function rebuild(serialized: SerializedDocument, target: Document, mirror: Mirror): void {
  // The browser picks standards or quirks mode while parsing, so the doctype has to go through the parser.
  const doctype = serialized.childNodes.find((child) => child.type === 'doctype')
  target.open()
  target.write(doctype ? toDoctypeHtml(doctype) : '')
  target.close()
  target.replaceChildren()

  mirror.set(target, serialized.id)
  for (const child of serialized.childNodes) target.append(buildNode(child, target, mirror))
}

function toDoctypeHtml({ name, publicId, systemId }: SerializedDoctype): string {
  const quoted = [publicId, systemId].map((id) => `"${id.replace(/[<>"]/g, '')}"`)
  const ids = publicId ? ` PUBLIC ${quoted.join(' ')}` : systemId ? ` SYSTEM ${quoted[1]}` : ''
  return `<!DOCTYPE ${name.replace(/[<>"]/g, '')}${ids}>`
}

export function buildNode(serialized: SerializedChild, target: Document, mirror: Mirror): Node {
  const node = createNode(serialized, target, mirror)
  mirror.set(node, serialized.id)
  return node
}

function createNode(serialized: SerializedChild, target: Document, mirror: Mirror): Node {
  switch (serialized.type) {
    case 'element':
      return buildElement(serialized, target, mirror)
    case 'text':
      return target.createTextNode(serialized.text)
    case 'comment':
      return target.createComment(serialized.text)
    case 'doctype':
      return target.implementation.createDocumentType(serialized.name, serialized.publicId, serialized.systemId)
  }
}

function buildElement(serialized: SerializedElement, target: Document, mirror: Mirror): Element {
  const { namespace, attributes, childNodes, state, css } = serialized
  const tagName = css === undefined ? serialized.tagName : 'style'
  const element = namespace ? target.createElementNS(namespace, tagName) : target.createElement(tagName)

  // Browsers only run scripts whose type is JavaScript.
  if (element.localName === 'script') element.setAttribute('type', 'text/plain')
  for (const [name, value] of Object.entries(attributes)) writeAttribute(element, name, value)

  element.append(...childNodes.map((child) => buildNode(child, target, mirror)))
  if (css !== undefined) element.replaceChildren(css)
  if (state) writeState(element, state)
  return element
}

export function writeAttribute(element: Element, name: string, value: string | null): void {
  const lowerName = name.toLowerCase()
  if (lowerName.startsWith('on') || (element.localName === 'script' && lowerName === 'type')) return
  if (value === null) element.removeAttribute(name)
  else element.setAttribute(name, value)
}

export function writeState(element: Element, state: ElementState): void {
  for (const key of STATE_KEYS) {
    if (state[key] !== undefined) Object.assign(element, { [key]: state[key] })
  }
}
