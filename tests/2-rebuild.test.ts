import { beforeEach, describe, expect, test } from 'vitest'
import shopPage from '../playground/page.html?raw'
import { Mirror } from '../src/shared/mirror.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import type { SerializedElement } from '../src/shared/types.ts'
import { allNodes, openPage, replay } from './helpers.ts'

declare global {
  interface Window {
    sideEffects: number
  }
}

beforeEach(() => {
  window.sideEffects = 0
})

describe('structure', () => {
  test('rebuilds the same markup', () => {
    const source = openPage(`<!DOCTYPE html>
      <html lang="en">
        <head><title>Shop</title><style>h1 > em { color: red }</style></head>
        <body><!-- promo --><h1 title="a &quot;quote&quot;">5 &lt; 6 <em>yes</em></h1></body>
      </html>`)
    const { target } = replay(source)

    expect(target.documentElement.outerHTML).toBe(source.documentElement.outerHTML)
  })

  test('registers rebuilt nodes under their original ids', () => {
    const source = openPage('<!DOCTYPE html><ul><li>one</li><li>two</li></ul>')
    const { target, sourceMirror, targetMirror } = replay(source)
    const second = source.querySelectorAll('li')[1]!

    expect(targetMirror.getNode(sourceMirror.getId(second)!)).toBe(target.querySelectorAll('li')[1])
    expect(allNodes(target).map((node) => targetMirror.getId(node))).toEqual(
      allNodes(source).map((node) => sourceMirror.getId(node)),
    )
  })

  test('keeps adjacent text nodes separate', () => {
    const source = openPage('<!DOCTYPE html><p></p>')
    source.querySelector('p')!.append('Total: ', '$5')
    const { target } = replay(source)

    expect([...target.querySelector('p')!.childNodes].map((node) => node.textContent)).toEqual(['Total: ', '$5'])
  })

  test.each([
    ['standards', '<!DOCTYPE html><p>hi</p>', 'CSS1Compat'],
    ['quirks', '<p>hi</p>', 'BackCompat'],
    ['legacy quirks', '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN"><p>hi</p>', 'BackCompat'],
  ])('renders a %s mode page in the same mode', (_mode, html, compatMode) => {
    const source = openPage(html)
    expect(source.compatMode).toBe(compatMode)

    expect(replay(source).target.compatMode).toBe(compatMode)
  })
})

describe('state that is not in the HTML', () => {
  test('restores what the user typed and selected', () => {
    const source = openPage(`<!DOCTYPE html>
      <input id="name" value="default">
      <textarea>default</textarea>
      <select><option value="s">S</option><option value="m">M</option></select>
      <input id="on" type="checkbox">
      <input id="off" type="checkbox" checked>`)
    source.querySelector<HTMLInputElement>('#name')!.value = 'Ada'
    source.querySelector('textarea')!.value = 'Leave at door'
    source.querySelector('select')!.value = 'm'
    source.querySelector<HTMLInputElement>('#on')!.checked = true
    source.querySelector<HTMLInputElement>('#off')!.checked = false
    const { target } = replay(source)

    expect(target.querySelector<HTMLInputElement>('#name')!.value).toBe('Ada')
    expect(target.querySelector('textarea')!.value).toBe('Leave at door')
    expect(target.querySelector('select')!.value).toBe('m')
    expect(target.querySelector<HTMLInputElement>('#on')!.checked).toBe(true)
    expect(target.querySelector<HTMLInputElement>('#off')!.checked).toBe(false)
  })

  test.each([['s'], ['m'], ['l'], ['s', 'l']])('restores a selection of %s %s', (...values) => {
    const source = openPage(`<!DOCTYPE html><select>
      <option value="s">S</option><optgroup><option value="m" selected>M</option></optgroup><option value="l">L</option>
    </select>`)
    const select = source.querySelector('select')!
    select.multiple = values.length > 1
    for (const option of select.options) option.selected = values.includes(option.value)
    const { target } = replay(source)

    expect(Array.from(target.querySelector('select')!.selectedOptions, (option) => option.value)).toEqual(values)
  })

  test('restores CSS rules added from JavaScript', () => {
    const source = openPage('<!DOCTYPE html><style></style><p>hi</p>')
    source.querySelector('style')!.sheet!.insertRule('p { color: rgb(1, 2, 3) }')
    const { target } = replay(source)

    expect(target.defaultView!.getComputedStyle(target.querySelector('p')!).color).toBe('rgb(1, 2, 3)')
  })
})

describe('linked stylesheets', () => {
  test('are copied into the recording, so the replay does not need the original file', async () => {
    const url = new URL('./fixtures/linked.css', import.meta.url)
    const source = openPage('<!DOCTYPE html><p>hi</p>')
    const link = source.createElement('link')
    link.rel = 'stylesheet'
    link.href = url.href
    source.head.append(link)
    await new Promise((resolve) => link.addEventListener('load', resolve))
    const { target } = replay(source)
    const style = target.defaultView!.getComputedStyle(target.querySelector('p')!)

    expect(target.querySelector('link')).toBeNull()
    expect(style.color).toBe('rgb(1, 2, 3)')
    expect(style.backgroundImage).toBe(`url("${new URL('bg.png', url).href}")`)
  })
})

describe('safety', () => {
  test.each([
    ['an uppercase script tag', { tagName: 'SCRIPT', childNodes: [{ type: 'text', id: 4, text: 'parent.sideEffects++' }] }],
    ['markup hidden in form state', { state: { innerHTML: '<img src="x:" onerror="parent.sideEffects++">' } }],
  ])('ignores %s in a tampered recording', async (_name, tampering) => {
    const element = { type: 'element', id: 3, tagName: 'div', attributes: {}, childNodes: [], ...tampering }
    const page = new PageBuilder(openPage(), new Mirror())
    page.rebuild({ type: 'document', id: 1, childNodes: [element as SerializedElement] })
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(window.sideEffects).toBe(0)
  })

  test('never runs recorded scripts', () => {
    const source = openPage('<!DOCTYPE html><p>hi</p><script>parent.sideEffects++</script>')
    expect(window.sideEffects).toBe(1)
    replay(source)

    expect(window.sideEffects).toBe(1)
  })

  test('never runs inline event handlers', () => {
    const { target } = replay(openPage('<!DOCTYPE html><button onclick="parent.sideEffects++">Buy</button>'))
    target.querySelector('button')!.click()

    expect(window.sideEffects).toBe(0)
  })
})

describe('rendering', () => {
  test('draws SVG', () => {
    const { target } = replay(
      openPage('<!DOCTYPE html><svg viewBox="0 0 10 10" width="100"><circle cx="5" cy="5" r="5" /></svg>'),
    )

    expect(target.querySelector('circle')!.getBoundingClientRect().width).toBe(100)
  })

  test('lays out the playground page identically', () => {
    const source = openPage(shopPage)
    const { sourceMirror, targetMirror } = replay(source)
    const boxOf = (node: Node | undefined) => (node as Element | undefined)?.getBoundingClientRect().toJSON()

    for (const element of source.querySelectorAll('body, body *:not(script)')) {
      const rebuilt = targetMirror.getNode(sourceMirror.getId(element)!)
      expect(boxOf(rebuilt), element.outerHTML.slice(0, 80)).toEqual(boxOf(element))
    }
  })
})
