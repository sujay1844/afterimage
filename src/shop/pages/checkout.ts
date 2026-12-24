import { paymentFlags, wrapPriceFor } from '../bugs.ts'
import { CARD_DOCUMENT, checkCard, fillTestCard, onCardEnter } from '../card-frame.ts'
import {
  type Cart, countItems, type Delivery, DELIVERIES, emptyCart, formatPrice, getCart, type Line, nameOf, priceOf, totalsOf,
} from '../cart.ts'
import { createPage, find, html, type Markup, render } from '../html.ts'
import type { Page } from '../main.ts'
import { describeCount, drawLine, sumRows } from '../parts.ts'
import { linkTo, navigate } from '../router.ts'
import { type Order, saveOrder } from './thanks.ts'

const COUNTRIES = [
  'Austria', 'Belgium', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Ireland', 'Italy', 'Latvia', 'Lithuania',
  'Netherlands', 'Norway', 'Poland', 'Portugal', 'Spain', 'Sweden', 'United Kingdom',
]
/** What to say when a field is not filled in properly. */
const CHECKS: Record<string, (value: string) => string> = {
  'full-name': (value) => (value.trim() ? '' : 'Enter your name.'),
  email: (value) => (/^\S+@\S+$/.test(value.trim()) ? '' : 'Enter an email address, such as you@example.com.'),
  country: (value) => (value ? '' : 'Choose a country.'),
}

export function checkoutPage(identify: (user: string) => void): Page {
  const cart = getCart()
  const title = 'Checkout'
  if (cart.lines.length === 0) return { title, element: createPage('message', emptyContent()) }

  const element = createPage(title.toLowerCase(), checkoutContent(cart))
  const form = find<HTMLFormElement>(element, 'form')
  const frame = find<HTMLIFrameElement>(element, 'iframe')
  frame.srcdoc = CARD_DOCUMENT

  const chosenDelivery = () => new FormData(form).get('delivery') as Delivery
  const showSums = () => render(find(element, '#sums'), sumRows(cart, chosenDelivery()))

  showSums()
  onCardEnter(frame, () => form.requestSubmit())
  find(element, '#deliveries').addEventListener('change', showSums)
  find(element, '#test-card').addEventListener('click', () => {
    fillTestCard(frame)
    showProblem(element, 'card', '')
  })
  find<HTMLInputElement>(element, '#email').addEventListener('change', ({ target }) => {
    const [user, domain] = (target as HTMLInputElement).value.trim().split('@')
    if (user && domain) identify(user)
  })
  // Complaints go away as soon as there is nothing left to complain about.
  form.addEventListener('input', ({ target }) => {
    const { id } = target as HTMLInputElement
    if (CHECKS[id] && element.querySelector(`#${id}[aria-invalid]`)) checkField(element, id)
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!checkForm(element, frame)) return
    void pay(form, describeOrder(cart, chosenDelivery()))
  })
  return { title, element }
}

function describeOrder(cart: Cart, delivery: Delivery): Omit<Order, 'id'> {
  const { total } = totalsOf(cart, delivery)
  const wrapNote = cart.giftWrap ? `Gift wrapped for ${formatPrice(wrapPriceFor(delivery))}` : null
  return { lines: cart.lines, total, delivery, wrapNote }
}

async function pay(form: HTMLFormElement, order: Omit<Order, 'id'>): Promise<void> {
  const button = find<HTMLButtonElement>(form, '#pay')
  const message = find(form, '#payment-message')
  button.disabled = true
  message.textContent = ''
  try {
    saveOrder({ ...order, id: await requestPayment(order) })
    emptyCart()
    navigate(linkTo('thanks'))
  } catch (error) {
    console.error('Payment failed:', (error as Error).message)
    message.textContent = 'Payment failed. Please try again.'
    button.disabled = false
  }
}

async function requestPayment({ total, lines: items }: Omit<Order, 'id'>): Promise<string> {
  const response = await fetch('/shop/api/pay', { method: 'POST', body: JSON.stringify({ total, items, ...paymentFlags }) })
  const { orderId, error } = (await response.json()) as { orderId?: string; error?: string }
  if (!response.ok || !orderId) throw new Error(error ?? `The server answered ${response.status}`)
  return orderId
}

/** Moves the focus to the first field with a problem. Returns whether there was none. */
function checkForm(page: HTMLElement, frame: HTMLIFrameElement): boolean {
  const invalidFields = Object.keys(CHECKS).flatMap((id) => checkField(page, id) ?? [])
  const invalidCard = checkCard(frame)
  showProblem(page, 'card', invalidCard ? `Check the ${invalidCard.label}.` : '')

  const first = invalidFields[0] ?? invalidCard?.input
  first?.focus()
  return !first
}

/** Returns the field if there is something wrong with it. */
function checkField(page: HTMLElement, id: string): HTMLElement | null {
  const field = find<HTMLInputElement | HTMLSelectElement>(page, `#${id}`)
  const problem = CHECKS[id]!(field.value)
  if (problem) field.setAttribute('aria-invalid', 'true')
  else field.removeAttribute('aria-invalid')
  showProblem(page, id, problem)
  return problem ? field : null
}

function showProblem(page: HTMLElement, id: string, problem: string): void {
  const message = find(page, `#${id}-problem`)
  if (message.textContent !== problem) message.textContent = problem
}

function checkoutContent(cart: Cart): Markup {
  return html`<h1 tabindex="-1">Checkout</h1>
    <form class="columns" novalidate>
      <div class="steps">
        <fieldset>
          <legend>You</legend>
          <div class="field">
            <label for="full-name">Full name</label>
            <input id="full-name" name="name" type="text" autocomplete="name" required aria-describedby="full-name-problem">
            <p class="problem" id="full-name-problem"></p>
          </div>
          <div class="field">
            <label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="email" required aria-describedby="email-problem">
            <p class="problem" id="email-problem"></p>
          </div>
        </fieldset>
        <fieldset>
          <legend>Delivery</legend>
          <div id="deliveries">${Object.entries(DELIVERIES).map(deliveryOption)}</div>
          <div class="field">
            <label for="country">Country</label>
            <select id="country" name="country" autocomplete="country-name" required aria-describedby="country-problem">
              <option value="">Choose a country</option>
              ${COUNTRIES.map((country) => html`<option>${country}</option>`)}
            </select>
            <p class="problem" id="country-problem"></p>
          </div>
        </fieldset>
        <fieldset>
          <legend>Card</legend>
          <p class="muted">Nothing is charged here, so please do not enter a real card.</p>
          <button type="button" class="text-button" id="test-card">Fill in a test card</button>
          <iframe id="card-frame" title="Card details"></iframe>
          <p class="problem" id="card-problem" role="status"></p>
        </fieldset>
      </div>
      <section class="summary" aria-labelledby="summary-title">
        <h2 id="summary-title">${describeCount(countItems(cart))}</h2>
        <ul class="summary-lines" tabindex="0" aria-label="Your order">${cart.lines.map(summaryLine)}</ul>
        <div id="sums"></div>
        <button type="submit" class="button" id="pay">Pay now</button>
        <p class="payment-message" id="payment-message" role="alert"></p>
      </section>
    </form>`
}

function emptyContent(): Markup {
  return html`<h1 tabindex="-1">Nothing to pay for yet</h1>
    <p>Your cart is empty.</p>
    <a class="button" href="${linkTo()}">Look at the kites</a>`
}

function deliveryOption([id, { name, detail, price }]: [string, (typeof DELIVERIES)[Delivery]]): Markup {
  return html`<div class="choice">
    <input type="radio" name="delivery" id="delivery-${id}" value="${id}" aria-describedby="delivery-${id}-detail" ${id === 'standard' && 'checked'}>
    <label for="delivery-${id}">${name}</label>
    <span class="price">${price ? formatPrice(price) : 'Free'}</span>
    <span class="muted" id="delivery-${id}-detail">${detail}</span>
  </div>`
}

function summaryLine(line: Line): Markup {
  return html`<li>${drawLine(line)}<span>${nameOf(line)} ×&nbsp;${line.quantity}</span><span class="price">${formatPrice(priceOf(line))}</span></li>`
}
