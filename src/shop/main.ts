import { start } from '../recorder/client.ts'
import { drawMark } from './art.ts'
import { countItems, getCart, onCartChange } from './cart.ts'
import { closeDrawer, setUpDrawer } from './drawer.ts'
import { find, html, render } from './html.ts'
import { cartPage } from './pages/cart.ts'
import { checkoutPage } from './pages/checkout.ts'
import { homePage } from './pages/home.ts'
import { missingPage } from './pages/missing.ts'
import { productPage } from './pages/product.ts'
import { thanksPage } from './pages/thanks.ts'
import { describeCount } from './parts.ts'
import { findProduct } from './products.ts'
import { linkTo, startRouter } from './router.ts'
import './quantity-picker.ts'

export type Page = { title: string; element: HTMLElement }

/** The server keeps visits private when it is open to the internet. */
const isPublic = !['localhost', '127.0.0.1'].includes(location.hostname)
const client = start({ server: location.origin, writeKey: 'demo' })

renderHeader()
renderFooter()
setUpDrawer()
startRouter((params) => {
  const { title, element } = openPage(params)
  closeDrawer()
  document.title = `${title} | First Decoction`
  find(document, '#main').replaceChildren(element)
  markCurrentLink()
})
onCartChange(updateCount)
// Coming back to a page can start a new session.
window.addEventListener('pageshow', renderFooter)

function openPage(params: URLSearchParams): Page {
  switch (params.get('page')) {
    case null:
      return homePage()
    case 'product': {
      const product = findProduct(params.get('id'))
      return product ? productPage(product) : missingPage()
    }
    case 'cart':
      return cartPage()
    case 'checkout':
      return checkoutPage((user) => client.identify(user))
    case 'thanks':
      return thanksPage()
    default:
      return missingPage()
  }
}

function renderHeader(): void {
  render(
    find(document, '#site-header'),
    html`<a class="brand" href="${linkTo()}">${drawMark()}<span>First Decoction</span></a>
      <nav aria-label="Main">
        <a href="${linkTo('cart')}" aria-describedby="cart-count">
          Cart <span class="count" id="cart-count" aria-hidden="true"></span>
        </a>
      </nav>`,
  )
  updateCount()
}

function updateCount(): void {
  const count = countItems(getCart())
  const badge = find(document, '#cart-count')
  badge.textContent = String(count)
  badge.setAttribute('aria-label', describeCount(count))
  badge.classList.toggle('zero', count === 0)
}

function markCurrentLink(): void {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('#site-header a')) {
    if (link.href === location.href) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}

function renderFooter(): void {
  render(
    find(document, '#site-footer'),
    html`<div>
        <p><strong>The shop</strong><br>8th Cross, Malleshwaram, Bengaluru<br>Monday to Saturday, seven to one</p>
        <p><strong>Lost the filter plate?</strong><br>Tell us the size and we post a new one<br>for the price of the stamp.</p>
      </div>
      <p class="recording">
        This is a demo shop, and your visit is being recorded.
        ${isPublic && 'Only you and the author can see it, and it is deleted after a week.'}
        <a href="/sessions/${client.sessionId}" target="_blank" rel="noopener">Watch your own replay</a>
      </p>`,
  )
}
