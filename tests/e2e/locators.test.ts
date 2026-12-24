import { resolve } from 'node:path'
import { type Browser, chromium, type Locator, type Page } from 'playwright'
import { build } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

let browser: Browser
let page: Page

beforeAll(async () => {
  const entry = resolve(import.meta.dirname, 'locate-entry.ts')
  const lib = { entry, name: 'Engine', formats: ['iife' as const] }
  const result = await build({ configFile: false, logLevel: 'error', publicDir: false, build: { write: false, lib } })
  const [{ output }] = result as unknown as [{ output: { code: string }[] }]
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage()
  await page.addInitScript(`${output[0]!.code};window.Engine = Engine`)
  await page.goto('about:blank')
})
afterAll(() => browser.close())

// Playwright has its own idea of names and roles, so only Playwright can say whether ours are right.
test.each([
  '<input x type="password" placeholder="Password">',
  '<input x type="password" title="Password">',
  '<label for="p">Password</label><input x id="p" type="password"><button aria-label="Password">show</button>',
  '<button hidden>Save</button><button x>Save</button>',
  '<div aria-hidden="true"><button>Save</button></div><button x>Save</button><button>Save</button>',
  '<dialog><button>Save</button></dialog><button x>Save</button>',
  '<button data-testid="save" hidden>Save</button><button x data-testid="save">Save</button>',
  '<label>Colors <select x multiple><option>Red</option></select></label>',
  '<label>Colors <select x size="4"><option>Red</option></select></label>',
  '<label>City <input x list="cities"></label><datalist id="cities"><option>Oslo</option></datalist>',
  '<details><summary x>More</summary>text</details>',
  '<details><summary>More</summary>text</details><details><summary x>Even more</summary>text</details>',
  '<div role="tabpanel" x>Contents</div>',
  '<div role="textbox" contenteditable x>Draft</div>',
  '<button x>n<u>o</u>w</button>',
  '<button x>Pay <my-price>5</my-price>.00</button>',
  '<button x><div>Two</div><div>lines</div></button>',
  '<label for="f">First</label><label for="f">Second</label><input x id="f">',
  '<label for="f1">First</label><label>Wrapped <input x id="f1"></label>',
  '<ul id="item"><li>a</li></ul><ul id="item"><li x>b</li></ul>',
  '<span id="a">Billing</span><span id="b">Name</span><input x aria-labelledby="a b">',
  '<h5 x>Small print</h5>',
  '<a x href="/"><img alt="Home"> page</a>',
  '<button x title="Close"></button>',
  '<input x type="submit" value="Send">',
  '<div role="checkbox" x>Agree</div>',
])('finds exactly the element that was used: %s', async (html) => {
  await page.setContent(html)
  const code = await page.evaluate(() => (window as never as { Engine: { locatorInPage(): string } }).Engine.locatorInPage())
  const locator = new Function('page', `return ${code}`)(page) as Locator
  const found = await locator.evaluateAll((elements) => elements.map((element) => element.hasAttribute('x')))
  expect(found, code).toEqual([true])
})
