import { describe, expect, test } from 'vitest'
import { Mirror } from '../src/shared/mirror.ts'
import { snapshot } from '../src/recorder/serialize.ts'
import { allNodes, findElement, flatten, openPage } from './helpers.ts'

const PAGE = `<!DOCTYPE html>
<html lang="en">
  <head><title>Shop</title></head>
  <body><!-- promo --><h1 class="big" data-id="7">Hello &amp; welcome</h1></body>
</html>`

describe('mirror', () => {
  test('looks nodes up in both directions', () => {
    const mirror = new Mirror()
    const node = document.createElement('p')
    mirror.set(node, 42)

    expect(mirror.getId(node)).toBe(42)
    expect(mirror.getNode(42)).toBe(node)
    expect(mirror.getId(document.createElement('p'))).toBeUndefined()
    expect(mirror.getNode(43)).toBeUndefined()
  })
})

describe('snapshot', () => {
  test('captures elements, attributes and text', () => {
    const result = snapshot(openPage(PAGE), new Mirror())

    expect(result.type).toBe('document')
    expect(findElement(result, 'html').attributes).toEqual({ lang: 'en' })
    expect(findElement(result, 'h1')).toMatchObject({
      attributes: { class: 'big', 'data-id': '7' },
      childNodes: [{ type: 'text', text: 'Hello & welcome' }],
    })
  })

  test('captures the doctype and comments', () => {
    const nodes = flatten(snapshot(openPage(PAGE), new Mirror()))

    expect(nodes).toContainEqual(expect.objectContaining({ type: 'doctype', name: 'html' }))
    expect(nodes).toContainEqual(expect.objectContaining({ type: 'comment', text: ' promo ' }))
  })

  test('survives JSON unchanged', () => {
    const result = snapshot(openPage(PAGE), new Mirror())

    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })

  test('gives every node a unique id and registers it in the mirror', () => {
    const page = openPage(PAGE)
    const mirror = new Mirror()
    const ids = flatten(snapshot(page, mirror)).map((node) => node.id)

    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(allNodes(page).map((node) => mirror.getId(node)))).toEqual(new Set(ids))
  })

  test('keeps existing ids when the same page is snapshotted again', () => {
    const page = openPage(PAGE)
    const mirror = new Mirror()
    const before = flatten(snapshot(page, mirror)).map((node) => node.id)
    const heading = page.querySelector('h1')!
    const headingId = mirror.getId(heading)

    const added = page.createElement('p')
    page.body.prepend(added)
    snapshot(page, mirror)

    expect(mirror.getId(heading)).toBe(headingId)
    expect(before).not.toContain(mirror.getId(added))
  })

  test('does not change the page it records', () => {
    const page = openPage(PAGE)
    const before = page.documentElement.outerHTML
    snapshot(page, new Mirror())

    expect(page.documentElement.outerHTML).toBe(before)
  })

  test('leaves out script and noscript contents, which the user never sees', () => {
    const page = openPage('<!DOCTYPE html><script>/* secret */</script><noscript>secret</noscript>')

    expect(JSON.stringify(snapshot(page, new Mirror()))).not.toContain('secret')
  })

  test('makes relative URLs absolute, because the replay lives at another address', () => {
    const page = openPage('<!DOCTYPE html><img src="cat.png"><a href="/cart">Cart</a>')
    const result = snapshot(page, new Mirror())

    expect(findElement(result, 'img').attributes.src).toBe(new URL('cat.png', page.baseURI).href)
    expect(findElement(result, 'a').attributes.href).toBe(new URL('/cart', page.baseURI).href)
  })

  test('makes URLs inside inline CSS absolute', () => {
    const page = openPage('<!DOCTYPE html><style>p { background: url(a.png) }</style><p style="background: url(\'b.png\')"></p>')
    const result = snapshot(page, new Mirror())

    expect(findElement(result, 'style').childNodes).toMatchObject([
      { text: `p { background: url(${new URL('a.png', page.baseURI).href}) }` },
    ])
    expect(findElement(result, 'p').attributes.style).toBe(`background: url('${new URL('b.png', page.baseURI).href}')`)
  })
})
