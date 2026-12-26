import { chromium, type Locator, type Page } from 'playwright'

/** Sends a few made-up customers through the demo shop, so that there is something to look at. */
const base = process.argv[2] ?? 'http://localhost:4600'
const AT_ONCE = 3

class Visitor {
  readonly page: Page
  private pointer = { x: 640, y: 300 }

  constructor(page: Page) {
    this.page = page
  }

  pause(ms: number) {
    return this.page.waitForTimeout(ms * (0.7 + Math.random() * 0.6))
  }

  /** Moves the mouse in a slight curve, like a hand does. */
  async moveTo(target: Locator) {
    await target.scrollIntoViewIfNeeded()
    const box = (await target.boundingBox())!
    const from = this.pointer
    const to = { x: box.x + box.width * (0.3 + Math.random() * 0.4), y: box.y + box.height / 2 }
    const bend = (Math.random() - 0.5) * 80
    const steps = 12
    for (let step = 1; step <= steps; step++) {
      const progress = (1 - Math.cos((step / steps) * Math.PI)) / 2
      const curve = Math.sin(progress * Math.PI) * bend
      await this.page.mouse.move(from.x + (to.x - from.x) * progress + curve, from.y + (to.y - from.y) * progress + curve)
      await this.page.waitForTimeout(25)
    }
    this.pointer = to
  }

  async click(role: 'button' | 'link' | 'radio' | 'checkbox', name: string) {
    const target = this.page.getByRole(role, { name, exact: true }).first()
    await this.moveTo(target)
    await this.pause(150)
    await this.page.mouse.click(this.pointer.x, this.pointer.y)
    await this.pause(700)
  }

  async type(label: string, text: string) {
    const field = this.page.getByRole('textbox', { name: label, exact: true })
    await this.moveTo(field)
    await field.click()
    await field.pressSequentially(text, { delay: 55 })
    await this.pause(300)
  }

  async scroll(distance: number) {
    for (let step = 0; step < 8; step++) {
      await this.page.mouse.wheel(0, distance / 8)
      await this.page.waitForTimeout(70)
    }
    await this.pause(500)
  }

  async buy(product: string, count = 1) {
    await this.click('link', product)
    await this.scroll(250)
    for (let extra = 1; extra < count; extra++) await this.click('button', `One more ${product}`)
    await this.click('button', 'Add to cart')
    await this.click('link', 'View cart')
  }

  async checkOut(name: string, email: string, delivery: string) {
    await this.click('link', 'Go to checkout')
    await this.type('Full name', name)
    await this.type('Email', email)
    await this.click('radio', delivery)
    await this.page.getByRole('combobox', { name: 'City', exact: true }).selectOption('Bengaluru')
    await this.click('button', 'Fill in a test UPI ID')
    await this.click('button', 'Pay now')
    await this.pause(1800)
  }
}

const visits: ((visitor: Visitor) => Promise<void>)[] = [
  async (visitor) => {
    await visitor.scroll(700)
    await visitor.buy('House Blend')
    await visitor.click('checkbox', 'Gift wrap')
    await visitor.checkOut('Ananya Rao', 'ananya@example.com', 'Express')
    for (let attempt = 0; attempt < 4; attempt++) {
      await visitor.page.mouse.down()
      await visitor.page.mouse.up()
      await visitor.page.waitForTimeout(220)
    }
    await visitor.pause(2500)
  },
  async (visitor) => {
    await visitor.buy('Davara Set', 4)
    await visitor.checkOut('Karthik Shetty', 'karthik@example.com', 'Standard')
    await visitor.pause(1500)
    await visitor.click('button', 'Pay now')
    await visitor.pause(2500)
  },
  async (visitor) => {
    await visitor.scroll(500)
    await visitor.buy('House Blend')
    await visitor.click('button', 'One more House Blend, 80:20')
    await visitor.type('Discount code', 'KAAPI10')
    await visitor.click('button', 'Apply')
    for (let attempt = 0; attempt < 5; attempt++) {
      await visitor.page.mouse.down()
      await visitor.page.mouse.up()
      await visitor.page.waitForTimeout(260)
    }
    await visitor.pause(7000)
    await visitor.scroll(-400)
  },
  async (visitor) => {
    await visitor.click('button', 'Filters and tumblers')
    await visitor.click('button', 'Everything')
    await visitor.buy('House Blend')
    await visitor.type('Discount code', 'KAAPI10')
    await visitor.click('button', 'Apply')
    await visitor.checkOut('Faizan Ahmed', 'faizan@example.com', 'Standard')
    await visitor.pause(1500)
  },
  async (visitor) => {
    await visitor.scroll(900)
    await visitor.pause(6500)
    await visitor.scroll(-500)
    await visitor.click('link', 'Davara Set')
    await visitor.scroll(600)
    await visitor.pause(1500)
  },
  async (visitor) => {
    await visitor.buy('Davara Set')
    await visitor.click('checkbox', 'Gift wrap')
    await visitor.checkOut('Divya Nair', 'divya@example.com', 'Express')
    await visitor.scroll(-300)
    await visitor.pause(1500)
  },
]

const browser = await chromium.launch({ channel: 'chrome' })
const sizes = [[1280, 800], [1440, 900], [1180, 760], [1366, 768], [820, 1100], [1512, 860]] as const

async function send(index: number) {
  const [width, height] = sizes[index]!
  const context = await browser.newContext({ viewport: { width, height } })
  // On a public demo, this makes the visits samples that everyone can see.
  if (process.env.ADMIN_PASSWORD) await context.addCookies([{ name: 'visitor', value: process.env.ADMIN_PASSWORD, url: base }])
  const page = await context.newPage()
  await page.goto(`${base}/shop/`)
  try {
    await visits[index]!(new Visitor(page))
    console.log(`Visitor ${index + 1} is done`)
  } finally {
    await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })])
    await context.close()
  }
}

const waiting = visits.map((_, index) => index)
async function work() {
  for (let index = waiting.shift(); index !== undefined; index = waiting.shift()) await send(index)
}
const results = await Promise.allSettled(Array.from({ length: AT_ONCE }, work))
await browser.close()
for (const result of results) if (result.status === 'rejected') throw result.reason
