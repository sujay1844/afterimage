import { drawProduct } from './art.ts'
import { type Cart, type Delivery, DELIVERIES, formatPrice, type Line, totalsOf } from './cart.ts'
import { html, type Markup } from './html.ts'
import { findColour, findProduct, type Product } from './products.ts'

export const FORCES = [1, 2, 3, 4, 5, 6, 7]

export function drawLine({ productId, colour }: Line): Markup {
  return drawProduct(findProduct(productId)!, findColour(productId, colour)!.shades)
}

export function windScale({ wind }: Product): Markup {
  if (!wind) return html`<span class="wind">Fits every kite</span>`
  const [from, to] = wind
  return html`<span class="wind">
    Wind ${from} to ${to}
    <span class="wind-scale" aria-hidden="true">${FORCES.map((force) => html`<i class="${force >= from && force <= to && 'on'}"></i>`)}</span>
  </span>`
}

export function describeCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

export function sumRows(cart: Cart, delivery?: Delivery): Markup {
  const totals = totalsOf(cart, delivery)
  return html`<dl class="sums">
    ${row('Subtotal', formatPrice(totals.subtotal))}
    ${totals.discount > 0 && row(`Discount ${cart.discountCode}`, `−${formatPrice(totals.discount)}`)}
    ${cart.giftWrap && row('Gift wrap', formatPrice(totals.wrap))}
    ${delivery && row(`Delivery, ${DELIVERIES[delivery].name.toLowerCase()}`, totals.delivery ? formatPrice(totals.delivery) : 'Free')}
    <div class="total"><dt>Total</dt><dd>${formatPrice(totals.total)}</dd></div>
  </dl>`
}

function row(name: string, value: string): Markup {
  return html`<div><dt>${name}</dt><dd>${value}</dd></div>`
}
