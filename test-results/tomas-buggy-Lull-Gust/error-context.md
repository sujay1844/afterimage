# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tomas-buggy.spec.ts >> Lull & Gust
- Location: dist/exported/tomas-buggy.spec.ts:6:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 3

- Array []
+ Array [
+   "500 http://localhost:4600/shop/api/pay",
+ ]
```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - banner [ref=e2]:
    - link "Lull & Gust" [ref=e3] [cursor=pointer]:
      - /url: /shop/
    - navigation "Main" [ref=e10]:
      - link "Cart" [ref=e11] [cursor=pointer]:
        - /url: /shop/?page=cart
        - text: Cart
        - generic [aria-hidden] [ref=e12]: "4"
  - main [ref=e13]:
    - generic [ref=e14]:
      - heading "Checkout" [level=1] [ref=e15]
      - generic [ref=e16]:
        - generic [ref=e17]:
          - group "You" [ref=e18]:
            - generic [ref=e20]:
              - generic [ref=e21]: Full name
              - textbox "Full name" [required] [ref=e22]: Test User
              - paragraph
            - generic [ref=e23]:
              - generic [ref=e24]: Email
              - textbox "Email" [required] [ref=e25]: test@example.com
              - paragraph
          - group "Delivery" [ref=e26]:
            - generic [ref=e28]:
              - generic [ref=e29]:
                - radio "Standard" [checked] [ref=e30] [cursor=pointer]
                - generic [ref=e31] [cursor=pointer]: Standard
                - generic [ref=e32]: €4.90
                - generic [ref=e33]: Three to five working days
              - generic [ref=e34]:
                - radio "Express" [ref=e35] [cursor=pointer]
                - generic [ref=e36] [cursor=pointer]: Express
                - generic [ref=e37]: €12.50
                - generic [ref=e38]: Tomorrow, if you order before two
              - generic [ref=e39]:
                - radio "Collect from the shed" [ref=e40] [cursor=pointer]
                - generic [ref=e41] [cursor=pointer]: Collect from the shed
                - generic [ref=e42]: Free
                - generic [ref=e43]: Thursday to Saturday, ten to five
            - generic [ref=e44]:
              - generic [ref=e45]: Country
              - combobox "Country" [required] [ref=e46]:
                - option "Choose a country"
                - option "Austria"
                - option "Belgium" [selected]
                - option "Denmark"
                - option "Estonia"
                - option "Finland"
                - option "France"
                - option "Germany"
                - option "Ireland"
                - option "Italy"
                - option "Latvia"
                - option "Lithuania"
                - option "Netherlands"
                - option "Norway"
                - option "Poland"
                - option "Portugal"
                - option "Spain"
                - option "Sweden"
                - option "United Kingdom"
              - paragraph
          - group "Card" [ref=e47]:
            - paragraph [ref=e49]: Nothing is charged here, so please do not enter a real card.
            - button "Fill in a test card" [ref=e50] [cursor=pointer]
            - iframe [ref=e51]:
              - /baseURI: http://localhost:4600/shop/?page=checkout
              - generic [ref=f1e1]:
                - generic [ref=f1e2]:
                  - generic [ref=f1e3]: Card number
                  - textbox "Card number" [required] [ref=f1e4]:
                    - /placeholder: 0000 0000 0000 0000
                    - text: 4242 4242 4242 4242
                - generic [ref=f1e5]:
                  - generic [ref=f1e6]: Expiry date
                  - textbox "Expiry date" [required] [ref=f1e7]:
                    - /placeholder: MM/YY
                    - text: 12/34
                - generic [ref=f1e8]:
                  - generic [ref=f1e9]: Security code
                  - textbox "Security code" [required] [ref=f1e10]:
                    - /placeholder: "000"
                    - text: "123"
            - status
        - region "4 items" [ref=e52]:
          - heading "4 items" [level=2] [ref=e53]
          - list "Your order" [ref=e54]:
            - listitem [ref=e55]:
              - generic [ref=e69]: Pocket Sled, Lemon × 4
              - generic [ref=e70]: €76.00
          - generic [ref=e72]:
            - generic [ref=e73]:
              - term [ref=e74]: Subtotal
              - definition [ref=e75]: €76.00
            - generic [ref=e76]:
              - term [ref=e77]: Delivery, standard
              - definition [ref=e78]: €4.90
            - generic [ref=e79]:
              - term [ref=e80]: Total
              - definition [ref=e81]: €80.90
          - button "Pay now" [ref=e82] [cursor=pointer]
          - alert [ref=e83]: Payment failed. Please try again.
  - contentinfo [ref=e84]:
    - generic [ref=e85]:
      - paragraph [ref=e86]:
        - strong [ref=e87]: The shed
        - text: Slipway 4, on the estuaryThursday to Saturday, ten to five
      - paragraph [ref=e88]:
        - strong [ref=e89]: Broken spar?
        - text: Tell us the length and we post a new onefor the price of the stamp.
    - paragraph [ref=e90]:
      - text: This is a demo shop, and your visit is being recorded.
      - link "Watch your own replay" [ref=e91] [cursor=pointer]:
        - /url: /sessions/78098ff1-60a6-4181-9035-627a6c3cd49f
  - status
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test'
  2  | 
  3  | // Generated from http://localhost:4600/sessions/7c79479b-87f1-4089-ad33-973df6f8be08
  4  | // What went wrong there: POST http://localhost:4600/shop/api/pay 500
  5  | // What the user typed was not recorded, so the values below are made up.
  6  | test('Lull & Gust', async ({ page }) => {
  7  |   const problems: string[] = []
  8  |   page.on('pageerror', ({ message }) => problems.push(message))
  9  |   page.on('response', (response) => {
  10 |     if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`)
  11 |   })
  12 | 
  13 |   await page.goto('http://localhost:4600/shop/')
  14 |   await page.getByRole('link', { name: 'Pocket Sled', exact: true }).click()
  15 |   await expect(page).toHaveURL((url) => (url.pathname + url.search).startsWith('/shop/?page=product&id=pocket-sled'))
  16 |   await page.getByRole('button', { name: 'One more Pocket Sled', exact: true }).click()
  17 |   await page.getByRole('button', { name: 'One more Pocket Sled', exact: true }).click()
  18 |   await page.getByRole('button', { name: 'One more Pocket Sled', exact: true }).click()
  19 |   await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  20 |   await page.getByRole('link', { name: 'View cart', exact: true }).click()
  21 |   await expect(page).toHaveURL((url) => (url.pathname + url.search).startsWith('/shop/?page=cart'))
  22 |   await page.getByRole('link', { name: 'Go to checkout', exact: true }).click()
  23 |   await expect(page).toHaveURL((url) => (url.pathname + url.search).startsWith('/shop/?page=checkout'))
  24 |   await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Test User')
  25 |   await page.getByRole('textbox', { name: 'Email', exact: true }).fill('test@example.com')
  26 |   await page.getByRole('radio', { name: 'Standard', exact: true }).click()
  27 |   await page.getByRole('combobox', { name: 'Country', exact: true }).selectOption('Belgium')
  28 |   await page.getByRole('button', { name: 'Fill in a test card', exact: true }).click()
  29 |   await page.getByRole('button', { name: 'Pay now', exact: true }).click()
  30 | 
  31 |   // Errors can take a moment to show up.
  32 |   await page.waitForLoadState('networkidle')
> 33 |   expect(problems).toEqual([])
     |                    ^ Error: expect(received).toEqual(expected) // deep equality
  34 | })
  35 | 
```