import { countItems, formatPrice, getCart, keyOf, type Line, priceOf, totalsOf } from './cart.ts'
import { find, html, render } from './html.ts'
import { linkTo } from './router.ts'
import { describeCount, drawLine } from './parts.ts'
import { findProduct } from './products.ts'

export function setUpDrawer(): void {
  const drawer = getDrawer()
  drawer.addEventListener('click', ({ target, clientX }) => {
    const isOutside = target === drawer && clientX < drawer.getBoundingClientRect().left
    if (isOutside || (target as Element).closest('a, [data-action="close-drawer"]')) drawer.close()
  })
}

export function openDrawer(added: Line): void {
  const { lines } = getCart()
  // The new one goes first, where it can be seen without scrolling.
  const sorted = lines.toSorted((a, b) => Number(keyOf(b) === keyOf(added)) - Number(keyOf(a) === keyOf(added)))
  const drawer = getDrawer()
  render(
    drawer,
    html`<header>
        <h2 id="drawer-title">In your cart</h2>
        <button type="button" class="icon-button" data-action="close-drawer" aria-label="Close">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
        </button>
      </header>
      <ul class="drawer-lines" tabindex="0" aria-label="Items in your cart">
        ${sorted.map(
          (line) => html`<li>
            ${drawLine(line)}
            <div>
              <strong>${findProduct(line.productId)!.name}</strong>
              <span class="muted">${line.colour} ×&nbsp;${line.quantity}</span>
            </div>
            <span class="price">${formatPrice(priceOf(line))}</span>
          </li>`,
        )}
      </ul>
      <footer>
        <p class="sum"><span>${describeCount(countItems(getCart()))}</span><strong>${formatPrice(totalsOf(getCart()).subtotal)}</strong></p>
        <a class="button" href="${linkTo('cart')}">View cart</a>
        <button type="button" class="button quiet" data-action="close-drawer">Keep looking</button>
      </footer>`,
  )
  drawer.showModal()
}

export function closeDrawer(): void {
  getDrawer().close()
}

function getDrawer(): HTMLDialogElement {
  return find<HTMLDialogElement>(document, '#drawer')
}
