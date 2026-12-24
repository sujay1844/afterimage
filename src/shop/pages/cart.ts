import { onApplyDiscount } from '../bugs.ts'
import {
  formatPrice, getCart, isDiscountCode, keyOf, type Line, nameOf, priceOf, updateCart, withQuantity, WRAP_PRICE,
} from '../cart.ts'
import { createPage, find, html, type Markup, render } from '../html.ts'
import type { Page } from '../main.ts'
import { drawLine, sumRows } from '../parts.ts'
import { findProduct } from '../products.ts'
import { QuantityPicker } from '../quantity-picker.ts'
import { linkTo } from '../router.ts'
import { showToast } from '../toast.ts'

export function cartPage(): Page {
  const element = createPage('cart', cartContent(''))
  const renderAgain = () => {
    const draft = element.querySelector<HTMLInputElement>('#discount-code')?.value ?? ''
    const restoreFocus = rememberFocus(element)
    render(element, cartContent(draft))
    restoreFocus()
  }
  const change = (changes: Parameters<typeof updateCart>[0]) => {
    updateCart(changes)
    renderAgain()
  }

  onApplyDiscount(element, () => {
    const code = find<HTMLInputElement>(element, '#discount-code').value.trim().toUpperCase()
    if (isDiscountCode(code)) return change({ discountCode: code })
    find(element, '#discount-message').textContent = code ? `We do not know the code ${code}.` : 'Enter a code first.'
  })
  element.addEventListener('change', ({ target }) => {
    const { lines } = getCart()
    if (target instanceof QuantityPicker) change({ lines: withQuantity(lines, target.dataset.key!, target.value) })
    if ((target as Element).id === 'gift-wrap') change({ giftWrap: (target as HTMLInputElement).checked })
  })
  element.addEventListener('click', ({ target }) => {
    const { action, key } = (target as Element).closest('button')?.dataset ?? {}
    if (action === 'remove-discount') change({ discountCode: null })
    if (action === 'remove') removeLine(key!)
  })
  return { title: 'Your cart', element }

  function removeLine(key: string): void {
    const { lines } = getCart()
    const removed = lines.find((line) => keyOf(line) === key)!
    change({ lines: lines.filter((line) => line !== removed) })
    find(element, 'h1').focus()
    showToast(`Removed ${nameOf(removed)}`, {
      label: 'Undo',
      run() {
        updateCart({ lines })
        if (element.isConnected) renderAgain()
      },
    })
  }
}

function cartContent(discountDraft: string): Markup {
  const cart = getCart()
  if (cart.lines.length === 0) return emptyContent()
  return html`<h1 tabindex="-1">Your cart</h1>
    <div class="columns">
      <ul class="lines">${cart.lines.map(cartLine)}</ul>
      <section class="summary" aria-labelledby="summary-title">
        <h2 id="summary-title">Summary</h2>
        <div class="choice">
          <input type="checkbox" id="gift-wrap" aria-describedby="gift-wrap-detail" ${cart.giftWrap && 'checked'}>
          <label for="gift-wrap">Gift wrap</label>
          <span class="price">${formatPrice(WRAP_PRICE)}</span>
          <span class="muted" id="gift-wrap-detail">Brown paper, kite string and a card</span>
        </div>
        ${cart.discountCode ? appliedDiscount(cart.discountCode) : discountField(discountDraft)}
        ${sumRows(cart)}
        <a class="button" href="${linkTo('checkout')}">Go to checkout</a>
      </section>
    </div>`
}

function emptyContent(): Markup {
  return html`<div class="empty">
    <h1 tabindex="-1">Your cart is empty</h1>
    <p>Light air this morning, picking up later. A good day to choose something.</p>
    <a class="button" href="${linkTo()}">Look at the kites</a>
  </div>`
}

function cartLine(line: Line): Markup {
  const name = nameOf(line)
  const { name: productName, price } = findProduct(line.productId)!
  return html`<li>
    ${drawLine(line)}
    <div class="line-text">
      <h2><a href="${linkTo('product', line.productId)}" aria-label="${name}">${productName}</a></h2>
      <span class="muted">${line.colour}, ${formatPrice(price)} each</span>
    </div>
    <quantity-picker value="${line.quantity}" label="${name}" data-key="${keyOf(line)}"></quantity-picker>
    <strong class="price">${formatPrice(priceOf(line))}</strong>
    <button type="button" class="text-button" data-action="remove" data-key="${keyOf(line)}" aria-label="Remove ${name}">Remove</button>
  </li>`
}

function discountField(draft: string): Markup {
  return html`<div class="discount">
    <label for="discount-code">Discount code</label>
    <div>
      <input id="discount-code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${draft}" aria-describedby="discount-message" data-replay-unmask>
      <button type="button" class="button quiet" data-action="apply-discount">Apply</button>
    </div>
    <p id="discount-message" role="status"></p>
  </div>`
}

function appliedDiscount(code: string): Markup {
  return html`<div class="discount applied">
    <p role="status"><strong>${code}</strong> takes 10% off.</p>
    <button type="button" class="text-button" data-action="remove-discount">Remove discount</button>
  </div>`
}

/** Rendering replaces the element that has the focus, so its successor gets it. */
function rememberFocus(root: HTMLElement): () => void {
  const focused = document.activeElement
  if (!focused || !root.contains(focused)) return () => {}
  if (focused instanceof QuantityPicker) {
    const button = focused.shadowRoot!.activeElement
    const selector = `quantity-picker[data-key="${focused.dataset.key}"]`
    return () => button && root.querySelector<QuantityPicker>(selector)?.focusLike(button)
  }
  return () => root.querySelector<HTMLElement>(focused.id ? `#${focused.id}` : 'h1')?.focus()
}
