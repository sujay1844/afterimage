import { describe, expect, test } from 'vitest'
import { splitRules } from '../src/engine/css.ts'
import { VirtualPage } from '../src/engine/page.ts'
import { type TextMoment, TextTimeline } from '../src/engine/text.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import { Mirror } from '../src/shared/mirror.ts'
import { mirrorPage, openPage, outline, wait } from './helpers.ts'
import { createRandom, editRandomly } from './random.ts'

/** Turns the engine's page back into a real one, which is what seeking does. */
function render(page: VirtualPage): Document {
  const target = openPage()
  const { document, sheets } = JSON.parse(JSON.stringify(page.snapshot()!))
  new PageBuilder(target, new Mirror()).rebuild(document, sheets)
  return target
}

describe('virtual page', () => {
  test.each(Array.from({ length: 20 }, (_, seed) => [seed]))('agrees with the browser, seed %i', async (seed) => {
    const { source, events } = mirrorPage('<!DOCTYPE html><ul><li>A</li><li>B</li></ul>')
    const page = new VirtualPage()
    const random = createRandom(seed + 1000)
    const detached: Node[] = []
    let applied = 0

    for (let batch = 0; batch < 40; batch++) {
      for (let edit = random(12); edit >= 0; edit--) editRandomly(source, detached, random)
      await Promise.resolve()
      while (applied < events.length) page.apply(events[applied++]!)
      if (batch % 5 === 4) expect(outline(render(page)), `batch ${batch}`).toEqual(outline(source))
    }
  })

  test('forgets nodes that are gone', async () => {
    const { source, events } = mirrorPage('<!DOCTYPE html><main></main>')
    const page = new VirtualPage()
    page.apply(events[0]!)
    const before = page.size
    source.querySelector('main')!.innerHTML = '<p>a</p>'.repeat(50)
    await wait()
    source.querySelector('main')!.innerHTML = ''
    await wait()
    events.slice(1).forEach((event) => page.apply(event))

    expect(page.size).toBe(before)
  })

  test('keeps form state, rules and scroll positions', async () => {
    const { source, events } = mirrorPage(`<!DOCTYPE html><style>p { color: rgb(1, 1, 1) } b { color: red }</style>
      <p>hi</p><form><input id="text">
      <input type="radio" name="r" id="a"><input type="radio" name="r" id="b">
      <select><option>one</option><option>two</option></select></form>
      <div style="height:30px;overflow:auto"><p style="height:500px"></p></div>`)
    const sheet = source.querySelector('style')!.sheet!
    sheet.insertRule('p { color: rgb(2, 2, 2) }', 1)
    sheet.deleteRule(2)
    source.querySelector<HTMLInputElement>('#text')!.value = 'Ada'
    source.querySelector<HTMLInputElement>('#a')!.click()
    source.querySelector<HTMLInputElement>('#b')!.click()
    source.querySelector('select')!.value = 'two'
    source.querySelector('div')!.scrollTop = 40
    await wait(250)
    const page = new VirtualPage()
    events.forEach((event) => page.apply(event))
    const target = render(page)

    expect(target.querySelector('style')!.sheet!.cssRules).toHaveLength(2)
    expect(target.defaultView!.getComputedStyle(target.querySelector('p')!).color).toBe('rgb(2, 2, 2)')
    expect(target.querySelector<HTMLInputElement>('#text')!.value).toBe('Ada')
    expect(target.querySelector<HTMLInputElement>('#a')!.checked).toBe(false)
    expect(target.querySelector<HTMLInputElement>('#b')!.checked).toBe(true)
    expect(target.querySelector('select')!.value).toBe('two')
    expect(Object.values(page.snapshot()!.scroll)).toEqual([[0, 40]])
  })
})

test.each([
  'a{b:c}d{e:f}',
  '@media print{a{b:c}d{e:f}}g{h:i}',
  '@import url(x;y.css);a{b:c}',
  'a{background:url(data:image/png;base64,}{)}b{c:d}',
  `a::before{content:"}{\\""}b{c:d}`,
  '/* } */a{b:c}/* { */ /* x */b{c:d}',
  '@layer base, theme;@layer base{a{b:c}}',
  '.a\\{b{c:d}e{f:g}',
  '.card{color:red;&:hover{color:blue}}p{q:r}',
  'a{b:c',
])('splits rules like the browser does: %s', (css) => {
  const page = openPage('<!DOCTYPE html><style></style>')
  const style = page.querySelector('style')!
  style.textContent = css

  expect(splitRules(css)).toHaveLength(style.sheet!.cssRules.length)
})

test('forgets where an element was scrolled to when it moves, like the browser', async () => {
  const { source, events } = mirrorPage(
    '<!DOCTYPE html><main></main><div style="height: 20px; overflow: auto"><p style="height: 200px">x</p></div>',
  )
  const page = new VirtualPage()
  const scrollNow = () => {
    events.splice(0).forEach((event) => page.apply(event))
    return Object.values(page.snapshot()!.scroll)
  }
  const box = source.querySelector('div')!
  box.scrollTop = 50
  await wait(100)
  expect(scrollNow()).toEqual([[0, 50]])
  source.querySelector('main')!.append(box)
  await wait(100)
  expect(box.scrollTop).toBe(0)
  expect(scrollNow()).toEqual([])
})

describe('text timeline', () => {
  test('knows what was on the page, and when', async () => {
    const { source, events } = mirrorPage(
      '<!DOCTYPE html><title>Shop</title><main><p id="status">Pay <b>now</b></p><dialog>Closed</dialog></main>',
    )
    const status = source.querySelector('#status')!
    const steps = [
      () => (status.innerHTML = 'Payment <b>failed</b>'),
      () => status.setAttribute('hidden', ''),
      () => status.removeAttribute('hidden'),
      () => source.querySelector('dialog')!.setAttribute('open', ''),
      () => status.remove(),
    ]
    for (const step of steps) {
      step()
      await wait()
    }
    const moments: TextMoment[] = []
    const page = new VirtualPage()
    const timeline = new TextTimeline((moment) => moments.push(moment))
    events.filter(({ type }) => type !== 'input').forEach((event, index) => {
      const timed = { ...event, timestamp: index * 1000 }
      timeline.update(timed, page.apply(timed))
    })
    timeline.finish(9000)

    expect(moments.map(({ text, from, to }) => [text, from, to])).toEqual([
      ['Pay now', 0, 1000],
      ['Payment failed', 1000, 2000],
      ['Payment failed', 3000, 5000],
      ['Closed', 4000, 9000],
    ])
  })
})
