import { drawProduct } from './art.ts'
import { type Cart, type Delivery, DELIVERIES, formatPrice, type Line, totalsOf } from './cart.ts'
import { html, type Markup } from './html.ts'
import { findOption, findProduct, type Product } from './products.ts'

export const HOURS = ['6 am', '8 am', '11 am', '1 pm', '4 pm', '7 pm', '11 pm']

export function drawLine({ productId, option }: Line): Markup {
  return drawProduct(findProduct(productId)!, findOption(productId, option)!.shades)
}

export function dayScale({ hours }: Product): Markup {
  if (!hours) return html`<span class="hours">Good at any hour</span>`
  const [from, to] = hours
  return html`<span class="hours">
    ${HOURS[from - 1]} to ${HOURS[to - 1]}
    <span class="day-scale" aria-hidden="true">${HOURS.map((_, index) => html`<i class="${index + 1 >= from && index + 1 <= to && 'on'}"></i>`)}</span>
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
