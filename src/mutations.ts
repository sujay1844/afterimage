import type { Mirror } from './mirror'
import { isElement, isTag, readAttribute, readCss, readText, serializeNode, toAbsoluteCss } from './snapshot'
import type { DomChanges } from './types'

/**
 * Reduces a batch of mutation records to its net effect.
 *
 * By the time the records arrive, the DOM has already reached its final state. So they only tell us which nodes were
 * touched, and the current DOM tells us where those nodes ended up.
 */
export function toDomChanges(records: MutationRecord[], source: Document, mirror: Mirror): DomChanges {
  const { touched, attributes, texts, styles } = groupRecords(records, mirror)

  const isKnown = (node: Node) => mirror.getId(node) !== undefined
  // Nodes below a new ancestor are not reachable, because serializing that ancestor already includes them.
  const isReachable = (node: Node) => {
    let parent = node.parentNode
    while (parent && parent !== source && isKnown(parent)) parent = parent.parentNode
    return parent === source
  }
  const isUpdatable = (node: Node) => isKnown(node) && isReachable(node)

  // Serializing gives new nodes an id, so everything that depends on who is known has to be decided first.
  const known = new Set([...touched].filter(isKnown))
  const placeable = new Set([...touched].filter(isReachable))
  for (const node of known) {
    // Moving a <style> makes the browser parse it again, which drops the rules added by JavaScript.
    if (placeable.has(node) && isElement(node)) findStyles(node).forEach((style) => styles.add(style))
  }
  const updatedAttributes = [...attributes].filter(([element]) => isUpdatable(element))
  const updatedTexts = [...texts].filter(isUpdatable)
  const updatedStyles = [...styles].filter(isUpdatable)

  const changes: DomChanges = {
    removes: Array.from(known, (node) => mirror.getId(node)!),
    adds: inInsertionOrder(placeable).map((node) => ({
      parentId: mirror.getId(node.parentNode!)!,
      nextId: node.nextSibling && mirror.getId(node.nextSibling)!,
      node: known.has(node) ? mirror.getId(node)! : serializeNode(node, mirror),
    })),
    attributes: updatedAttributes.map(([element, names]) => ({
      id: mirror.getId(element)!,
      values: Object.fromEntries(Array.from(names, (name) => [name, readAttribute(element, name)])),
    })),
    texts: updatedTexts.map((node) => ({ id: mirror.getId(node)!, text: readText(node) })),
    styles: updatedStyles.map((style) => ({
      id: mirror.getId(style)!,
      css: readCss(style) ?? toAbsoluteCss(style.textContent, style.baseURI),
    })),
  }

  for (const node of touched) {
    if (!source.contains(node)) mirror.forget(node)
  }
  return changes
}

function groupRecords(records: MutationRecord[], mirror: Mirror) {
  const touched = new Set<Node>()
  const attributes = new Map<Element, Set<string>>()
  const texts = new Set<Node>()
  const styles = new Set<Element>()

  for (const { type, target, attributeName, addedNodes, removedNodes } of records) {
    if (type === 'attributes') {
      const element = target as Element
      attributes.set(element, (attributes.get(element) ?? new Set()).add(attributeName!))
      continue
    }
    const style = [target, target.parentNode].find((node) => node && isElement(node) && isTag(node, 'style'))
    if (style) {
      styles.add(style as Element)
      removedNodes.forEach((node) => mirror.forget(node))
      continue
    }
    if (type === 'characterData') texts.add(target)
    addedNodes.forEach((node) => touched.add(node))
    removedNodes.forEach((node) => touched.add(node))
  }
  return { touched, attributes, texts, styles }
}

function findStyles(element: Element): Element[] {
  return isTag(element, 'style') ? [element] : [...element.querySelectorAll('style')]
}

/** Orders nodes so that each one's next sibling is in place before the node itself is inserted. */
function inInsertionOrder(nodes: Set<Node>): Node[] {
  const waiting = new Set(nodes)
  return [...nodes].flatMap((first) => {
    const run: Node[] = []
    for (let node: Node | null = first; node && waiting.delete(node); node = node.nextSibling) run.push(node)
    return run.reverse()
  })
}
