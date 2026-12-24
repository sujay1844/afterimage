import { describe, expect, test } from 'vitest'
import { VirtualPage } from '../src/engine/page.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import { Mirror } from '../src/shared/mirror.ts'
import { mirrorPage, openPage, outline, wait } from './helpers.ts'
import { createRandom, editRandomly } from './random.ts'

const LINKED = new URL('./fixtures/linked.css', import.meta.url).href
const LIST = '<!DOCTYPE html><ul><li id="a">A</li><li id="b">B</li><li id="c">C</li></ul>'

describe('DOM changes', () => {
  test.each<[string, (page: Document) => void]>([
    ['adding a subtree', (page) => page.body.insertAdjacentHTML('beforeend', '<p>new <b>bold</b></p>')],
    ['removing a node', (page) => page.querySelector('#b')!.remove()],
    ['changing text', (page) => void (page.querySelector('#a')!.firstChild!.nodeValue = 'changed')],
    ['reversing a list', (page) => page.querySelector('ul')!.append(...[...page.querySelectorAll('li')].reverse())],
    [
      'wrapping a node in a new parent',
      (page) => {
        const wrapper = page.createElement('div')
        page.querySelector('#b')!.replaceWith(wrapper)
        wrapper.append(page.createElement('i'), 'text')
        page.body.append(page.querySelector('#a')!)
        wrapper.append(page.querySelector('#c')!)
      },
    ],
    [
      'swapping parent and child',
      (page) => {
        const [list, item] = [page.querySelector('ul')!, page.querySelector('#a')!]
        page.body.append(list)
        page.body.append(item)
        item.append(list)
      },
    ],
    [
      'adding and removing in the same batch',
      (page) => {
        const flash = page.createElement('p')
        page.body.append(flash)
        flash.remove()
      },
    ],
    [
      'changing attributes',
      (page) => {
        page.querySelector('#a')!.setAttribute('class', 'on')
        page.querySelector('#b')!.removeAttribute('id')
      },
    ],
  ])('follows %s', async (_name, change) => {
    const { source, target } = mirrorPage(LIST)
    change(source)
    await wait()

    expect(outline(target)).toEqual(outline(source))
  })

  test('opens dialogs and popovers above the page, also in a snapshot', async () => {
    const html = '<!DOCTYPE html><dialog>Sure?</dialog><div popover>Menu</div>'
    const isShown = (page: Document) => [
      page.querySelector('dialog')!.matches(':modal'),
      page.querySelector('[popover]')!.matches(':popover-open'),
    ]
    const { source, target } = mirrorPage(html)
    source.querySelector('dialog')!.showModal()
    source.querySelector<HTMLElement>('[popover]')!.showPopover()
    await wait(50)
    expect(isShown(target)).toEqual([true, true])
    const focused = document.activeElement
    expect(isShown(mirrorPage(source).target)).toEqual([true, true])
    expect(document.activeElement).toBe(focused)

    source.querySelector<HTMLElement>('[popover]')!.hidePopover()
    source.querySelector('dialog')!.close()
    await wait(50)
    expect(isShown(target)).toEqual([false, false])
    expect(outline(target)).toEqual(outline(source))
  })

  test('catches changes made while a node was detached', async () => {
    const { source, target } = mirrorPage(LIST)
    const item = source.querySelector('#a')!
    item.remove()
    await wait()
    item.textContent = 'edited while away'
    await wait()
    source.body.append(item)
    await wait()

    expect(outline(target)).toEqual(outline(source))
  })

  test('sends ids, not content, when nodes only move', async () => {
    const { source, events } = mirrorPage(LIST)
    source.querySelector('ul')!.prepend(source.querySelector('#c')!)
    await wait()

    expect(events.find(({ type }) => type === 'mutation')).toMatchObject({ adds: [{ node: expect.any(Number) }] })
  })

  test.each(Array.from({ length: 20 }, (_, seed) => [seed]))('survives random edits, seed %i', async (seed) => {
    const { source, target } = mirrorPage(LIST)
    const random = createRandom(seed)
    const detached: Node[] = []

    for (let batch = 0; batch < 40; batch++) {
      for (let edit = random(12); edit >= 0; edit--) editRandomly(source, detached, random)
      await Promise.resolve()

      expect(outline(target), `batch ${batch}`).toEqual(outline(source))
    }
  })
})

describe('form fields', () => {
  const FORM = `<!DOCTYPE html><form>
    <input id="text" value="default"><input id="untouched"><textarea></textarea>
    <input type="radio" name="size" id="s"><input type="radio" name="size" id="m">
    <select><option>one</option><option>two</option></select>
  </form>`
  const readForm = (page: Document) =>
    Array.from(page.querySelectorAll<HTMLInputElement>('input, textarea, select'), (field) => [
      field.value,
      field.checked,
    ])

  test('follows typing, and the page clearing the field afterwards', async () => {
    const { source, target, events } = mirrorPage(FORM)
    const field = source.querySelector<HTMLInputElement>('#text')!
    field.focus()
    source.execCommand('selectAll')
    source.execCommand('insertText', false, 'hello')
    expect(target.querySelector<HTMLInputElement>('#text')!.value).toBe('hello')

    const sent = events.length
    field.value = 'hello'
    expect(events.length).toBe(sent)

    field.value = ''
    expect(target.querySelector<HTMLInputElement>('#text')!.value).toBe('')
  })

  test('follows radios and selects back and forth, attribute defaults and form resets', async () => {
    const { source, target } = mirrorPage(FORM)
    const [small, medium] = ['#s', '#m'].map((id) => source.querySelector<HTMLInputElement>(id)!)
    const select = source.querySelector('select')!
    const steps = [
      () => small!.click(),
      () => medium!.click(),
      () => small!.click(),
      () => (select.value = 'two'),
      () => (select.selectedIndex = 0),
      () => (select.value = 'two'),
      () => source.querySelector('#untouched')!.setAttribute('value', 'from attribute'),
      () => (source.querySelector('textarea')!.value = 'note'),
      () => source.querySelector('form')!.reset(),
    ]

    for (const [index, step] of steps.entries()) {
      step()
      await wait(5)
      expect(readForm(target), `step ${index}`).toEqual(readForm(source))
    }
  })

  test('follows a select without a choice, and text set as the content of a textarea', async () => {
    const { source, target, events } = mirrorPage('<!DOCTYPE html><select><option>a<option>b</select><textarea></textarea>')
    const select = source.querySelector('select')!
    select.selectedIndex = -1
    source.querySelector('textarea')!.textContent = 'note'
    await wait()
    expect(target.querySelector('select')!.selectedIndex).toBe(-1)
    expect(target.querySelector('textarea')!.value).toBe('note')
    expect(mirrorPage(source).target.querySelector('select')!.selectedIndex).toBe(-1)

    select.value = 'b'
    source.querySelector('textarea')!.setRangeText('foot', 0, 0)
    expect(target.querySelector('select')!.value).toBe('b')
    expect(target.querySelector('textarea')!.value).toBe('footnote')
    const page = new VirtualPage()
    events.forEach((event) => page.apply(event))
    expect(JSON.stringify(page.snapshot())).not.toContain('"tagName":"select","attributes":{},"childNodes":[],"state"')
  })
})

describe('stylesheets', () => {
  const colorOf = (page: Document) => page.defaultView!.getComputedStyle(page.querySelector('p')!).color
  const PAGE = '<!DOCTYPE html><style>p { color: rgb(1, 1, 1) }</style><p>hi</p>'

  test('follows rules inserted and deleted from JavaScript', async () => {
    const { source, target } = mirrorPage(PAGE)
    const sheet = source.querySelector('style')!.sheet!
    sheet.insertRule('p { color: rgb(2, 2, 2) }', 1)
    await wait()
    expect(colorOf(target)).toBe('rgb(2, 2, 2)')

    sheet.deleteRule(1)
    expect(colorOf(target)).toBe('rgb(1, 1, 1)')
  })

  test('counts rules like the browser, which drops those it does not know', async () => {
    const { source, events } = mirrorPage(
      '<!DOCTYPE html><style>p { color: red } i::-moz-focus-inner { top: 0 } p { color: rgb(1, 1, 1) }</style><p>hi</p>',
    )
    const sheet = source.querySelector('style')!.sheet!
    sheet.insertRule('b { color: red }', 2)
    await wait()
    sheet.deleteRule(1)
    const target = openPage()
    const page = new VirtualPage()
    events.forEach((event) => page.apply(event))
    new PageBuilder(target, new Mirror()).rebuild(JSON.parse(JSON.stringify(page.snapshot()!.document)))
    expect(colorOf(target)).toBe(colorOf(source))
  })

  test('follows a stylesheet that is turned off and on', async () => {
    const page = openPage(`<!DOCTYPE html><link rel="stylesheet" media="screen" href="${LINKED}"><p>hi</p>`)
    const link = page.querySelector('link')!
    await new Promise((resolve) => (link.onload = resolve))
    const { target } = mirrorPage(page)
    for (const isDisabled of [true, false]) {
      link.disabled = isDisabled
      await wait(100)
      expect(target.querySelector('style')!.media).toBe(isDisabled ? 'not all' : 'screen')
    }
  })

  test('follows new style text, new style elements and moved ones', async () => {
    const { source, target } = mirrorPage(PAGE)
    const style = source.querySelector('style')!
    style.textContent = 'p { color: rgb(3, 3, 3) }'
    style.sheet!.insertRule('p { color: rgb(4, 4, 4) }', 1)
    await wait()
    expect(colorOf(target)).toBe('rgb(4, 4, 4)')

    source.body.append(style)
    await wait()
    expect(colorOf(target)).toBe(colorOf(source))
    expect(colorOf(target)).toBe('rgb(3, 3, 3)')

    const added = source.createElement('style')
    source.body.append(added)
    added.sheet!.insertRule('p { color: rgb(5, 5, 5) }')
    await wait()
    expect(colorOf(target)).toBe('rgb(5, 5, 5)')
  })

  const addStylesheet = (page: Document, file: string) => {
    const link = page.createElement('link')
    link.rel = 'stylesheet'
    link.href = new URL(`./fixtures/${file}`, import.meta.url).href
    page.head.append(link)
    return new Promise((resolve) => link.addEventListener('load', resolve))
  }

  test('copies a stylesheet that loads after recording started', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><p>hi</p>')
    await addStylesheet(source, 'linked.css')

    expect(target.querySelector('link')).toBeNull()
    expect(colorOf(target)).toBe('rgb(1, 2, 3)')
  })

  test.each(['before', 'after'])('keeps shorthands that Chrome cannot print, loaded %s recording', async (moment) => {
    const page = openPage('<!DOCTYPE html><p>hi</p>')
    if (moment === 'before') await addStylesheet(page, 'shorthand.css')
    const { target } = mirrorPage(page)
    if (moment === 'after') await addStylesheet(page, 'shorthand.css')

    await expect
      .poll(() => target.defaultView!.getComputedStyle(target.querySelector('p')!).borderTopWidth)
      .toBe('3px')
  })
})

describe('scroll, pointer and stopping', () => {
  const TALL = '<!DOCTYPE html><div id="box" style="height: 50px; overflow: auto"><p style="height: 3000px"></p></div><p style="height: 3000px"></p>'

  test('follows scrolling of the page and of elements', async () => {
    const { source, target } = mirrorPage(TALL)
    source.defaultView!.scrollTo(0, 400)
    source.querySelector('#box')!.scrollTop = 70
    await wait(250)

    expect(target.scrollingElement!.scrollTop).toBe(400)
    expect(target.querySelector('#box')!.scrollTop).toBe(70)
  })

  test('batches mouse movement and records clicks', () => {
    const { source, events, stop } = mirrorPage(LIST)
    const init = { bubbles: true, clientX: 5, clientY: 6 }
    for (let i = 0; i < 100; i++) source.body.dispatchEvent(new MouseEvent('mousemove', init))
    source.querySelector('#a')!.dispatchEvent(new MouseEvent('click', init))
    stop()

    expect(events.find(({ type }) => type === 'click')).toMatchObject({ x: 5, y: 6 })
    const moves = events.filter((event) => event.type === 'mouse')
    expect(moves).toHaveLength(1)
    expect(moves[0]!.points.length).toBeLessThan(10)
  })

  test('keeps scroll positions and focus from before the recording, also in shadow roots', () => {
    const page = openPage('<!DOCTYPE html><div></div>')
    const root = page.querySelector('div')!.attachShadow({ mode: 'open' })
    root.innerHTML = '<input><p style="height: 50px; overflow: auto"><b style="display: block; height: 900px"></b></p>'
    root.querySelector('p')!.scrollTop = 80
    root.querySelector('input')!.focus()
    const { target, events } = mirrorPage(page)
    expect(target.querySelector('div')!.shadowRoot!.querySelector('p')!.scrollTop).toBe(80)
    expect(events[0]).toMatchObject({ type: 'snapshot', focus: expect.any(Number) })
  })

  test('leaves the patches of other tools in place, and sends nothing after stopping', async () => {
    const { source, events, stop } = mirrorPage('<!DOCTYPE html><input>', { signals: true })
    const view = source.defaultView!
    const input = source.querySelector('input')!
    const { fetch } = view
    const patched = (...args: Parameters<typeof fetch>) => fetch(...args)
    view.fetch = patched
    // React keeps the setter it finds when a field is created.
    const { set } = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value')!
    void view.fetch(LINKED)
    stop()

    const sent = events.length
    set!.call(input, 'later')
    await view.fetch(LINKED)
    await wait()
    expect(events).toHaveLength(sent)
    expect(view.fetch).toBe(patched)
    expect(Object.hasOwn(view.history, 'pushState')).toBe(false)
  })

  test('sends pending changes when stopped, then leaves the page alone', async () => {
    const { source, events, stop } = mirrorPage(LIST)
    const { insertRule } = source.defaultView!.CSSStyleSheet.prototype
    source.querySelector('#a')!.remove()
    stop()
    expect(events.at(-1)!.type).toBe('mutation')

    const sent = events.length
    source.body.append('more')
    await wait(150)
    expect(events.length).toBe(sent)
    expect(source.defaultView!.CSSStyleSheet.prototype.insertRule).not.toBe(insertRule)
  })
})
