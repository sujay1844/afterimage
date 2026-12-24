import { isDocument, isElement, isTag, type Root } from '../shared/dom.ts'
import type { DomChanges, RecordedEvent } from '../shared/types.ts'
import { getElement, type PageBuilder, rewriteCss, writeAttribute, writeLayer, writeState } from './rebuild.ts'

/** Applies one recorded event to the replayed page. Events that do not change the page are ignored. */
export function applyEvent(event: RecordedEvent, page: PageBuilder): void {
  const { mirror } = page
  switch (event.type) {
    case 'snapshot':
      page.rebuild(event.document, event.sheets)
      for (const [id, [x, y]] of Object.entries(event.scroll)) scrollTo(Number(id), x, y, page)
      return
    case 'mutation':
      return applyChanges(event, page)
    case 'input': {
      const element = getElement(event.id, mirror)
      if (!element) return
      writeState(element, event.state)
      return writeLayer(element, event.state.layer)
    }
    case 'rule': {
      const element = getElement(event.id, mirror)
      const sheet = element && isTag(element, 'style') && element.sheet
      return sheet ? applyRule(sheet, event.index, event.rule) : undefined
    }
    case 'scroll':
      return scrollTo(event.id, event.x, event.y, page)
  }
}

export function scrollTo(id: number, x: number, y: number, { mirror }: PageBuilder): void {
  const node = mirror.getNode(id)
  if (!node) return
  const element = isDocument(node) ? node.scrollingElement : isElement(node) ? node : null
  element?.scrollTo({ left: x, top: y, behavior: 'instant' })
}

function applyChanges(changes: DomChanges, page: PageBuilder): void {
  const { mirror } = page
  page.setSheets(changes.sheets ?? [])

  const removed = (changes.removes ?? []).map((id) => mirror.getNode(id)).filter((node) => node !== undefined)
  // Detaching everything first means a move can never put a node inside itself.
  for (const node of removed) node.parentNode?.removeChild(node)

  for (const { parentId, nextId, node } of changes.adds ?? []) {
    const parent = mirror.getNode(parentId)
    if (!parent) continue
    const document = isDocument(parent) ? parent : parent.ownerDocument!
    const child = typeof node === 'number' ? mirror.getNode(node) : page.build(node, document)
    const next = nextId === null ? undefined : mirror.getNode(nextId)
    if (child) parent.insertBefore(child, next?.parentNode === parent ? next : null)
  }
  for (const { hostId, root } of changes.roots ?? []) {
    const host = getElement(hostId, mirror)
    if (host) page.attachRoot(host, root)
  }
  page.finish()
  for (const { id, values } of changes.attributes ?? []) {
    const element = getElement(id, mirror)
    if (!element) continue
    for (const [name, value] of Object.entries(values)) writeAttribute(element, name, value)
  }
  for (const { id, text } of changes.texts ?? []) {
    const node = mirror.getNode(id)
    if (node) node.nodeValue = text
  }
  for (const { id, css } of changes.styles ?? []) {
    const element = getElement(id, mirror)
    if (element) applyCss(element, css, page)
  }
  for (const { rootId, sheetIds } of changes.adopted ?? []) {
    const root = mirror.getNode(rootId)
    if (root) page.adopt(root as Root, sheetIds)
  }
  for (const node of removed) {
    if (!node.isConnected) page.forget(node)
  }
}

function applyCss(element: Element, css: string, { mirror }: PageBuilder): void {
  if (isTag(element, 'style')) return element.replaceChildren(rewriteCss(css))

  // A linked stylesheet that finished loading becomes a <style>, like the ones in a snapshot.
  const style = element.ownerDocument.createElement('style')
  for (const { name, value } of element.attributes) writeAttribute(style, name, value)
  style.append(rewriteCss(css))
  mirror.set(style, mirror.getId(element)!)
  element.replaceWith(style)
}

function applyRule(sheet: CSSStyleSheet, index: number, rule: string | null): void {
  if (rule === null) {
    if (index < sheet.cssRules.length) sheet.deleteRule(index)
    return
  }
  // insertRule throws on syntax this browser does not support, while replaceSync just drops it.
  const parsed = new CSSStyleSheet()
  parsed.replaceSync(rule)
  if (parsed.cssRules.length > 0) sheet.insertRule(rewriteCss(rule), Math.min(index, sheet.cssRules.length))
}
