import type { Mirror } from './mirror'
import { buildNode, rebuild, writeAttribute, writeState } from './rebuild'
import { isElement, isTag } from './snapshot'
import type { DomChanges, RecordedEvent } from './types'

/** Applies one recorded event to the replayed document. Events that do not change the page are ignored. */
export function applyEvent(event: RecordedEvent, target: Document, mirror: Mirror): void {
  switch (event.type) {
    case 'snapshot':
      return rebuild(event.snapshot, target, mirror)
    case 'mutation':
      return applyChanges(event, target, mirror)
    case 'input': {
      const element = getElement(event.id, mirror)
      return element && writeState(element, event.state)
    }
    case 'rule': {
      const element = getElement(event.id, mirror)
      const sheet = element && isTag(element, 'style') && element.sheet
      return sheet ? applyRule(sheet, event.index, event.rule) : undefined
    }
    case 'scroll': {
      const element = mirror.getNode(event.id) === target ? target.scrollingElement : getElement(event.id, mirror)
      return element?.scrollTo({ left: event.x, top: event.y, behavior: 'instant' })
    }
  }
}

function getElement(id: number, mirror: Mirror): Element | undefined {
  const node = mirror.getNode(id)
  return node && isElement(node) ? node : undefined
}

function applyChanges(changes: DomChanges, target: Document, mirror: Mirror): void {
  const removed = changes.removes.map((id) => mirror.getNode(id)).filter((node) => node !== undefined)
  // Detaching everything first means a move can never put a node inside itself.
  for (const node of removed) node.parentNode?.removeChild(node)

  for (const { parentId, nextId, node } of changes.adds) {
    const child = typeof node === 'number' ? mirror.getNode(node) : buildNode(node, target, mirror)
    const next = nextId === null ? null : mirror.getNode(nextId)
    if (child) mirror.getNode(parentId)?.insertBefore(child, next ?? null)
  }
  for (const { id, values } of changes.attributes) {
    const element = getElement(id, mirror)
    if (!element) continue
    for (const [name, value] of Object.entries(values)) writeAttribute(element, name, value)
  }
  for (const { id, text } of changes.texts) {
    const node = mirror.getNode(id)
    if (node) node.nodeValue = text
  }
  for (const { id, css } of changes.styles) {
    const element = getElement(id, mirror)
    if (element) applyCss(element, css, target, mirror)
  }
  for (const node of removed) {
    if (!target.contains(node)) mirror.forget(node)
  }
}

function applyCss(element: Element, css: string, target: Document, mirror: Mirror): void {
  if (isTag(element, 'style')) return element.replaceChildren(css)

  // A linked stylesheet that finished loading becomes a <style>, like the ones in a snapshot.
  const style = target.createElement('style')
  for (const { name, value } of element.attributes) style.setAttribute(name, value)
  style.append(css)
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
  if (parsed.cssRules.length > 0) sheet.insertRule(rule, Math.min(index, sheet.cssRules.length))
}
