import { isElement, isTag, parentAcrossRoots, type Root } from '../shared/dom.ts'
import type { DomChanges } from '../shared/types.ts'
import { readCss, readRules, type Serializer, toAbsoluteCss } from './serialize.ts'

/** Changes that the browser does not report as mutation records. */
export class PendingChanges {
  hosts = new Set<Element>()
  /** Owners of stylesheets whose rules were changed one by one. */
  styles = new Set<Element>()
  sheets = new Set<CSSStyleSheet>()
  adopters = new Set<Root>()
}

/**
 * Reduces a batch of mutation records to its net effect.
 *
 * By the time the records arrive, the DOM has already reached its final state. So they only tell us which nodes were
 * touched, and the current DOM tells us where those nodes ended up.
 */
export function toDomChanges(
  records: MutationRecord[],
  pending: PendingChanges,
  source: Document,
  serializer: Serializer,
  onForget: (node: Node) => void,
): DomChanges {
  const { mirror, privacy } = serializer
  const { touched, attributes, texts, styles } = groupRecords(records, pending, mirror.delete.bind(mirror))

  const isKnown = (node: Node) => mirror.getId(node) !== undefined
  // Blocking an element, or no longer blocking it, replaces it as a whole.
  const replaced = [...attributes.keys()].filter((element) => isKnown(element) && serializer.isOutdated(element))
  const replacedIds = replaced.map((element) => mirror.getId(element)!)
  for (const element of replaced) {
    serializer.forget(element, onForget)
    touched.add(element)
  }
  // Nodes below a new ancestor are not reachable, because serializing that ancestor already includes them.
  const isReachable = (node: Node) => {
    let parent = parentAcrossRoots(node)
    while (parent && parent !== source && isKnown(parent)) {
      if (isElement(parent) && privacy.isBlocked(parent)) return false
      parent = parentAcrossRoots(parent)
    }
    return parent === source
  }
  const isUpdatable = (node: Node) =>
    isKnown(node) && isReachable(node) && !(isElement(node) && privacy.isBlocked(node))

  // Serializing gives new nodes an id, so everything that depends on who is known has to be decided first.
  const known = new Set([...touched].filter(isKnown))
  const placeable = new Set([...touched].filter(isReachable))
  for (const node of known) {
    // Moving a <style> makes the browser parse it again, which drops the rules added by JavaScript.
    if (placeable.has(node) && isElement(node)) findStyles(node).forEach((style) => styles.add(style))
  }
  const updatedHosts = [...pending.hosts].filter(isUpdatable)
  const updatedAttributes = [...attributes].filter(([element]) => isUpdatable(element))
  const updatedTexts = [...texts].filter(isUpdatable)
  const updatedStyles = [...styles].filter(isUpdatable)
  const updatedAdopters = [...pending.adopters].filter((root) => root === source || isUpdatable(root))

  const id = (node: Node) => mirror.getId(node)!
  const changes: Required<Omit<DomChanges, 'sheets'>> = {
    removes: [...replacedIds, ...Array.from(known, id)],
    adds: inInsertionOrder(placeable).map((node) => ({
      parentId: id(node.parentNode!),
      nextId: (node.nextSibling && mirror.getId(node.nextSibling)) ?? null,
      node: known.has(node) ? id(node) : serializer.node(node),
    })),
    roots: updatedHosts.flatMap((host) => {
      const root = serializer.rootOf(host)
      return root ? { hostId: id(host), root: serializer.root(root) } : []
    }),
    attributes: updatedAttributes.map(([element, names]) => ({
      id: id(element),
      values: Object.fromEntries(Array.from(names, (name) => [name, serializer.attribute(element, name)])),
    })),
    texts: updatedTexts.map((node) => ({ id: id(node), text: serializer.text(node) })),
    styles: updatedStyles.map((style) => ({
      id: id(style),
      css: (pending.styles.has(style) ? readRules(style) : readCss(style)) ?? toAbsoluteCss(style.textContent, style.baseURI),
    })),
    adopted: updatedAdopters.map((root) => ({ rootId: id(root), sheetIds: serializer.adopted(root) ?? [] })),
  }

  for (const node of touched) {
    if (!isInside(node, source)) serializer.forget(node, onForget)
  }
  const filled = Object.entries({ sheets: serializer.takeSheets(pending.sheets), ...changes }).filter(([, list]) => list.length > 0)
  return Object.fromEntries(filled)
}

function groupRecords(records: MutationRecord[], pending: PendingChanges, forget: (node: Node) => void) {
  const touched = new Set<Node>()
  const attributes = new Map<Element, Set<string>>()
  const texts = new Set<Node>()
  const styles = new Set(pending.styles)

  for (const { type, target, attributeName, addedNodes, removedNodes } of records) {
    if (type === 'attributes') {
      const element = target as Element
      attributes.set(element, (attributes.get(element) ?? new Set()).add(attributeName!))
      continue
    }
    const style = [target, target.parentNode].find((node) => node && isElement(node) && isTag(node, 'style'))
    if (style) {
      styles.add(style as Element)
      removedNodes.forEach(forget)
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

function isInside(node: Node, source: Document): boolean {
  let current: Node | null = node
  while (current && current !== source) current = parentAcrossRoots(current)
  return current === source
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
