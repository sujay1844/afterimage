# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: exported.spec.ts >> Test shop
- Location: dist/exported-MBOLg3/exported.spec.ts:7:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 3

- Array []
+ Array [
+   "No payment provider",
+ ]
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - heading "Test shop" [level=1] [ref=e2]
  - link "Next page" [ref=e3] [cursor=pointer]:
    - /url: "?page=2"
  - generic [ref=e4]:
    - text: Card holder
    - textbox "Card holder" [ref=e5]: test
  - button "Add to basket" [ref=e6]
  - button "Pay now" [active] [ref=e7]
  - list [ref=e8]:
    - listitem [ref=e9]: Teapot number 1
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test'
  2  | 
  3  | // Generated from http://localhost:65171/sessions/a48452e2-c0fd-40c8-8a00-2b4b5880a538
  4  | // What went wrong there:
  5  | //   Uncaught Error: No payment provider
  6  | // What the user typed was not recorded, so the values below are made up.
  7  | test('Test shop', async ({ page }) => {
  8  |   const problems: string[] = []
  9  |   page.on('pageerror', ({ message }) => problems.push(message))
  10 |   page.on('response', (response) => {
  11 |     if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`)
  12 |   })
  13 | 
  14 |   await page.goto('http://localhost:65171/site/index.html')
  15 |   await page.getByRole('textbox', { name: 'Card holder', exact: true }).fill('test')
  16 |   await page.getByRole('button', { name: 'Add to basket', exact: true }).click()
  17 |   await page.getByRole('button', { name: 'Pay now', exact: true }).click()
  18 | 
  19 |   // Errors can take a moment to show up.
  20 |   await page.waitForLoadState('networkidle')
> 21 |   expect(problems).toEqual([])
     |                    ^ Error: expect(received).toEqual(expected) // deep equality
  22 | })
  23 | 
```