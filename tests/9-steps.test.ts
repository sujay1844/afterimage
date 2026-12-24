import { page as browser } from 'vitest/browser'
import { describe, expect, test } from 'vitest'
import { locate } from '../src/engine/locator.ts'
import { VirtualPage } from '../src/engine/page.ts'
import { toPlaywrightTest, writeLocator } from '../src/engine/playwright.ts'
import { StepReader } from '../src/engine/steps.ts'
import { snapshot } from '../src/recorder/serialize.ts'
import { Mirror } from '../src/shared/mirror.ts'
import { mirrorPage, openPage, wait } from './helpers.ts'

/** The locator for the element with the attribute "x". */
function locatorFor(html: string, find = (page: Document): Element => page.querySelector('[x]')!): string {
  const source = openPage(html)
  const element = find(source)
  const mirror = new Mirror()
  const page = new VirtualPage()
  const document = snapshot(source, mirror)
  page.apply({ type: 'snapshot', document, sheets: [], width: 800, height: 600, scroll: {}, timestamp: 0 })
  return writeLocator(locate(page.get(mirror.getId(element)!)!))
}

describe('locators', () => {
  test.each([
    ['<button x>Pay <b>now</b></button>', `page.getByRole('button', { name: 'Pay now', exact: true })`],
    ['<button x data-testid=pay>Pay</button>', `page.getByTestId('pay')`],
    ['<button x aria-label="Close dialog">×</button>', `page.getByRole('button', { name: 'Close dialog', exact: true })`],
    ['<label>Email <input x type=email></label>', `page.getByRole('textbox', { name: 'Email', exact: true })`],
    ['<label for=p>PIN</label><input x id=p type=password>', `page.getByLabel('PIN', { exact: true })`],
    ['<a href=/><img alt="Home page"></a>'.replace('<a', '<a x'), `page.getByRole('link', { name: 'Home page', exact: true })`],
    ['<button>Add</button><button x>Add</button>', `page.getByRole('button', { name: 'Add', exact: true }).nth(1)`],
    ['<button>Add</button><button x id=second>Add</button>', `page.locator('#second')`],
    ['<main id=app><p>a</p><p x>b</p></main>', `page.locator('#app > p:nth-of-type(2)')`],
    [`<button x>It's "ok" \\ fine</button>`, `page.getByRole('button', { name: 'It\\'s "ok" \\\\ fine', exact: true })`],
  ])('%s', (html, expected) => {
    expect(locatorFor(html)).toBe(expected)
  })

  test('reaches into frames and shadow roots', () => {
    const inFrame = locatorFor('<iframe title="Card details"></iframe>', (page) => {
      const inner = page.querySelector('iframe')!.contentDocument!
      inner.body.innerHTML = '<button>Save</button>'
      return inner.querySelector('button')!
    })
    expect(inFrame).toBe(
      `page.frameLocator('iframe[title="Card details"]').getByRole('button', { name: 'Save', exact: true })`,
    )
    const inShadow = locatorFor('<my-picker></my-picker>', (page) => {
      const root = page.querySelector('my-picker')!.attachShadow({ mode: 'open' })
      root.innerHTML = '<p>1</p><p>2</p>'
      return root.lastElementChild!
    })
    expect(inShadow).toBe(`page.locator('html > body > my-picker p:nth-of-type(2)')`)
  })
})

test('turns a session into a test', async () => {
  const { source, events } = mirrorPage(
    `<title>Shop</title><form><label>Name <input></label><label><input type=checkbox> Gift</label>
    <label>Country <select><option>India</option><option>Japan</option></select></label><button>Buy</button></form>`,
    { signals: true, maskInputs: false },
  )
  source.querySelector('form')!.addEventListener('submit', (event) => {
    event.preventDefault()
    source.defaultView!.dispatchEvent(new ErrorEvent('error', { message: 'boom\nawait evil()' }))
  })
  const page = new VirtualPage()
  const reader = new StepReader(page)
  const frame = browser.frameLocator(browser.elementLocator(source.defaultView!.frameElement!))
  await frame.getByRole('textbox').fill("O'Neil")
  await frame.getByText('Gift').click()
  await frame.getByRole('combobox').selectOptions('Japan')
  await frame.getByRole('button').click()
  await frame.getByRole('button').click()
  await wait(50)
  for (const event of events) {
    page.apply(event)
    reader.read(event)
  }

  const code = toPlaywrightTest(reader.steps, { title: 'Shop', source: 'here' })
  const actions = code.split('\n').filter((line) => /^ {2}await page\.get/.test(line))
  expect(actions.map((line) => line.trim())).toEqual([
    `await page.getByRole('textbox', { name: 'Name', exact: true }).fill('O\\'Neil')`,
    `await page.getByRole('checkbox', { name: 'Gift', exact: true }).setChecked(true)`,
    `await page.getByRole('combobox', { name: 'Country', exact: true }).selectOption('Japan')`,
    `await page.getByRole('button', { name: 'Buy', exact: true }).click()`,
  ])
  expect(code).toContain('// What went wrong there: boom await evil()\n')
})
