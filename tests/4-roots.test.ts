import { describe, expect, test } from 'vitest'
import { mirrorPage, openPage, outline, wait } from './helpers.ts'

const colorOf = (element: Element) => element.ownerDocument.defaultView!.getComputedStyle(element).color

describe('shadow roots', () => {
  test('captures existing, new and late shadow roots, and changes inside them', async () => {
    const page = openPage('<!DOCTYPE html><div id="old"></div><div id="late"><b>slotted</b></div>')
    page.querySelector('#old')!.attachShadow({ mode: 'open' }).innerHTML = '<p>old</p>'
    const { source, target } = mirrorPage(page)
    expect(outline(target)).toEqual(outline(source))

    source.querySelector('#old')!.shadowRoot!.append('more')
    source.querySelector('#late')!.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>'
    const added = source.createElement('div')
    added.attachShadow({ mode: 'open' }).innerHTML = '<section><i>nested</i></section>'
    source.body.append(added)
    await wait()
    expect(outline(target)).toEqual(outline(source))

    added.shadowRoot!.querySelector('section')!.append(source.querySelector('#old')!)
    source.querySelector('#late')!.shadowRoot!.prepend('changed')
    await wait()
    expect(outline(target)).toEqual(outline(source))
  })

  test('captures closed shadow roots created while recording', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><div></div>')
    source.querySelector('div')!.attachShadow({ mode: 'closed' }).innerHTML = '<p>closed</p>'
    await wait()

    expect(target.querySelector('div')!.shadowRoot!.textContent).toBe('closed')
  })

  test('follows typing and scrolling inside a shadow root', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><div></div>')
    const root = source.querySelector('div')!.attachShadow({ mode: 'open' })
    root.innerHTML = '<input><section style="height:40px;overflow:auto"><p style="height:900px"></p></section>'
    await wait()
    root.querySelector('input')!.focus()
    source.execCommand('insertText', false, 'hi')
    root.querySelector('section')!.scrollTop = 33
    await wait(250)
    const copy = target.querySelector('div')!.shadowRoot!

    expect(copy.querySelector('input')!.value).toBe('hi')
    expect(copy.querySelector('section')!.scrollTop).toBe(33)
  })
})

describe('constructed stylesheets', () => {
  test('follows shared sheets, their edits and swaps', async () => {
    const page = openPage('<!DOCTYPE html><p>page</p><div></div>')
    const root = page.querySelector('div')!.attachShadow({ mode: 'open' })
    root.innerHTML = '<p>shadow</p>'
    const sheet = new page.defaultView!.CSSStyleSheet()
    sheet.replaceSync('p { color: rgb(1, 1, 1) }')
    page.adoptedStyleSheets = [sheet]
    root.adoptedStyleSheets = [sheet]
    const { target, events } = mirrorPage(page)
    const copies = () => [target.querySelector('p')!, target.querySelector('div')!.shadowRoot!.querySelector('p')!]

    expect(copies().map(colorOf)).toEqual(['rgb(1, 1, 1)', 'rgb(1, 1, 1)'])
    expect(JSON.stringify(events).match(/rgb\(1, 1, 1\)/g)).toHaveLength(1)

    sheet.replaceSync('p { color: rgb(2, 2, 2) }')
    expect(copies().map(colorOf)).toEqual(['rgb(2, 2, 2)', 'rgb(2, 2, 2)'])

    root.adoptedStyleSheets = []
    await wait()
    expect(copies().map(colorOf)).toEqual(['rgb(2, 2, 2)', 'rgb(0, 0, 0)'])
  })

  test('follows rules inserted inside @media', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><style>@media all { b { color: red } }</style><p>hi</p>')
    const media = source.querySelector('style')!.sheet!.cssRules[0] as CSSMediaRule
    media.insertRule('p { color: rgb(3, 3, 3) }')
    await wait()

    expect(colorOf(target.querySelector('p')!)).toBe('rgb(3, 3, 3)')
  })
})

describe('frames', () => {
  test('follows a same-origin frame, its changes, moves and reloads', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><main></main><aside></aside>')
    const frame = source.createElement('iframe')
    frame.srcdoc = '<!DOCTYPE html><style>p { color: rgb(4, 4, 4) }</style><p>one</p><input>'
    source.querySelector('main')!.append(frame)
    await new Promise((resolve) => frame.addEventListener('load', resolve))
    await wait()
    const copy = () => target.querySelector('iframe')!.contentDocument!
    expect(copy().querySelector('p')!.textContent).toBe('one')
    expect(colorOf(copy().querySelector('p')!)).toBe('rgb(4, 4, 4)')

    frame.contentDocument!.querySelector('p')!.textContent = 'two'
    frame.contentDocument!.querySelector('input')!.value = 'typed'
    await wait()
    expect(copy().querySelector('p')!.textContent).toBe('two')
    expect(copy().querySelector('input')!.value).toBe('typed')

    source.querySelector('aside')!.append(frame)
    await new Promise((resolve) => frame.addEventListener('load', resolve))
    await wait()
    expect(outline(copy())).toEqual(outline(frame.contentDocument!))
  })

  test('never loads the recorded address in the replay', async () => {
    const { source, target } = mirrorPage('<!DOCTYPE html><iframe src="https://example.invalid/"></iframe>')
    source.querySelector('iframe')!.src = 'https://example.invalid/other'
    await wait()

    expect(target.querySelector('iframe')!.hasAttribute('src')).toBe(false)
  })
})
