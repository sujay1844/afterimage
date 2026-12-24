// The bugs of this shop. All of them are on purpose, and adding "fixed" to the address switches them off.
import { WRAP_PRICE } from './cart.ts'

export const isFixed = new URLSearchParams(location.search).has('fixed')

/** Bug 1, on purpose: only the first Apply button gets a listener, and rendering the cart again replaces that button. */
export function onApplyDiscount(cartPage: HTMLElement, apply: () => void): void {
  const selector = '[data-action="apply-discount"]'
  if (!isFixed) return cartPage.querySelector(selector)?.addEventListener('click', apply)
  cartPage.addEventListener('click', ({ target }) => {
    if ((target as Element).closest(selector)) apply()
  })
}

/** Bug 2, on purpose: the price list has no gift wrap for express parcels, so looking it up returns undefined. */
const wrapPrices: Record<string, number> = {
  standard: WRAP_PRICE,
  collect: WRAP_PRICE,
  ...(isFixed && { express: WRAP_PRICE }),
}

export function wrapPriceFor(delivery: string): number {
  return wrapPrices[delivery]!
}

/** Bug 3, on purpose: the server refuses orders of four or more items, unless this flag comes with them. */
export const paymentFlags = isFixed ? { fixed: true } : {}
