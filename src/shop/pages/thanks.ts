import { type Delivery, formatPrice, type Line, nameOf } from '../cart.ts'
import { createPage, html, type Markup } from '../html.ts'
import type { Page } from '../main.ts'
import { drawLine } from '../parts.ts'
import { linkTo } from '../router.ts'

export type Order = { id: string; lines: Line[]; total: number; delivery: Delivery; wrapNote: string | null }

const STORAGE_KEY = 'shop:order'
const NEXT_STEPS: Record<Delivery, string> = {
  standard: 'We pack it today. It should be with you in two to four working days.',
  express: 'We pack it right away. It should be with you by noon tomorrow.',
  collect: 'It is waiting for you at the shop, Monday to Saturday from seven to one.',
}

export function saveOrder(order: Order): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(order))
}

export function thanksPage(): Page {
  const stored = sessionStorage.getItem(STORAGE_KEY)
  const content = stored ? receipt(JSON.parse(stored) as Order) : noOrder()
  return { title: 'Thank you', element: createPage('thanks', content) }
}

function receipt({ id, lines, total, delivery, wrapNote }: Order): Markup {
  return html`<div class="thanks-text">
      <h1 tabindex="-1">Thank you. Put the water on.</h1>
      <p>${NEXT_STEPS[delivery]}</p>
      <a class="button" href="${linkTo()}">Back to the coffee</a>
    </div>
    <section class="receipt" aria-labelledby="receipt-title">
      <h2 id="receipt-title">Order ${id}</h2>
      <ul class="summary-lines">${lines.map((line) => html`<li>${drawLine(line)}<span>${nameOf(line)} ×&nbsp;${line.quantity}</span></li>`)}</ul>
      ${wrapNote && html`<p class="muted">${wrapNote}</p>`}
      <p class="sum"><span>Paid</span><strong>${formatPrice(total)}</strong></p>
    </section>`
}

function noOrder(): Markup {
  return html`<div class="thanks-text">
    <h1 tabindex="-1">No order yet</h1>
    <p>Once you have ordered something, it shows up here.</p>
    <a class="button" href="${linkTo()}">Look at the coffee</a>
  </div>`
}
