import { parentAcrossRoots } from '../src/shared/dom.ts'

/** Small seeded generator, so that a failing run can be repeated. */
export function createRandom(seed: number): (max: number) => number {
  let state = seed + 1
  return (max) => {
    state = (state * 48271) % 2147483647
    return state % max
  }
}

export function editRandomly(page: Document, detached: Node[], random: (max: number) => number): void {
  const pick = <T,>(items: T[]) => items[random(items.length)]!
  const elements = findElements(page.body)
  const parent = pick(elements.map((element) => (random(2) && element.shadowRoot) || element))
  const position = pick<Node | null>([null, ...parent.childNodes])
  const node = pick(elements.flatMap((element) => [...element.childNodes])) ?? page.body.appendChild(page.createElement('p'))

  switch (random(9)) {
    case 0:
      return void parent.insertBefore(page.createElement(pick(['div', 'p', 'span'])), position)
    case 1:
      return void parent.insertBefore(page.createTextNode(`text ${random(100)}`), position)
    case 2:
    case 3:
      if (!containsAcrossRoots(node, parent) && node !== position) parent.insertBefore(node, position)
      return
    case 4:
      detached.push(node)
      return void node.parentNode!.removeChild(node)
    case 5: {
      const returning = detached.splice(random(detached.length || 1), 1)[0]
      if (returning && !containsAcrossRoots(returning, parent)) parent.insertBefore(returning, position)
      return
    }
    case 6: {
      const wrapper = page.createElement('section')
      node.parentNode!.replaceChild(wrapper, node)
      wrapper.append(pick(['before', '']), node)
      return
    }
    case 7: {
      const host = page.createElement(pick(['div', 'section']))
      parent.insertBefore(host, position)
      host.attachShadow({ mode: 'open' }).append(`shadow ${random(100)}`)
      return
    }
    case 8:
      if (node.nodeType === Node.TEXT_NODE) node.nodeValue = `edited ${random(100)}`
      else (node as Element).setAttribute('data-n', String(random(100)))
  }
}

function findElements(root: Element | ShadowRoot): Element[] {
  const own = 'attributes' in root ? [root as Element] : []
  const inner = 'shadowRoot' in root && root.shadowRoot ? findElements(root.shadowRoot) : []
  return [...own, ...inner, ...[...root.children].flatMap(findElements)]
}

function containsAcrossRoots(ancestor: Node, node: Node): boolean {
  for (let current: Node | null = node; current; current = parentAcrossRoots(current)) {
    if (current === ancestor) return true
  }
  return false
}
