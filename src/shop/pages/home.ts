import { drawHero, drawProduct } from '../art.ts'
import { formatPrice } from '../cart.ts'
import { createPage, find, html, type Markup } from '../html.ts'
import type { Page } from '../main.ts'
import { FORCES, windScale } from '../parts.ts'
import { CATEGORIES, type Product, PRODUCTS } from '../products.ts'
import { linkTo } from '../router.ts'

const SIGNS = [
  'Smoke drifts',
  'Leaves rustle',
  'Flags lift',
  'Paper takes off',
  'Small trees sway',
  'Umbrellas give up',
  'Stay for the soup',
]

export function homePage(): Page {
  const element = createPage(
    'home',
    html`<section class="hero" aria-labelledby="hero-title">
        <div class="hero-text">
          <h1 id="hero-title" tabindex="-1">Kites for the wind you actually have</h1>
          <p>We cut and sew them in a shed by the estuary. Every kite says which wind it likes, so you can stop guessing.</p>
          <button type="button" class="button" data-action="show-kites">See the kites</button>
        </div>
        ${drawHero()}
      </section>
      <section class="shelf" aria-labelledby="shelf-title">
        <header>
          <h2 id="shelf-title">On the shelf</h2>
          <div class="filters" role="group" aria-label="Show">
            ${filterButton('all', 'Everything', true)}
            ${Object.entries(CATEGORIES).map(([category, name]) => filterButton(category, name))}
          </div>
          <p class="shown muted" role="status"></p>
        </header>
        <ul class="cards">${PRODUCTS.map(card)}</ul>
      </section>
      <section class="wind-section" aria-labelledby="wind-title">
        <div>
          <h2 id="wind-title">What flies when</h2>
          <p>Look out of the window, find the column, pick a kite. Forces are on the Beaufort scale.</p>
        </div>
        ${windTable()}
      </section>`,
  )
  const showCategory = (category: string) => {
    for (const button of element.querySelectorAll<HTMLElement>('[data-filter]')) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === category))
    }
    const cards = [...element.querySelectorAll<HTMLElement>('[data-category]')]
    cards.forEach((item) => (item.hidden = category !== 'all' && item.dataset.category !== category))
    find(element, '.shown').textContent = `${cards.filter(({ hidden }) => !hidden).length} of ${cards.length}`
  }

  showCategory('all')
  element.addEventListener('click', ({ target }) => {
    const { filter, action } = (target as Element).closest('button')?.dataset ?? {}
    if (filter) showCategory(filter)
    if (action === 'show-kites') find(element, '.shelf').scrollIntoView()
  })
  return { title: 'Kites for the wind you have', element }
}

function filterButton(category: string, name: string, isPressed = false): Markup {
  return html`<button type="button" data-filter="${category}" aria-pressed="${String(isPressed)}">${name}</button>`
}

function card(product: Product): Markup {
  return html`<li class="card" data-category="${product.category}">
    ${drawProduct(product, product.colours[0]!.shades)}
    <h3><a href="${linkTo('product', product.id)}">${product.name}</a></h3>
    <span class="price">${formatPrice(product.price)}</span>
    <p>${product.summary}</p>
    ${windScale(product)}
  </li>`
}

function windTable(): Markup {
  return html`<div class="wind-table" role="region" aria-labelledby="wind-title" tabindex="0">
    <table>
      <thead>
        <tr>
          <th scope="col">Kite</th>
          ${FORCES.map((force) => html`<th scope="col"><b>${force}</b> ${SIGNS[force - 1]}</th>`)}
        </tr>
      </thead>
      <tbody>${PRODUCTS.map(windRow)}</tbody>
    </table>
  </div>`
}

function windRow({ name, wind }: Product): Markup | null {
  if (!wind) return null
  const [from, to] = wind
  const cells = FORCES.map((force) => {
    const isFlying = force >= from && force <= to
    return html`<td class="${isFlying && 'flies'} ${force === to && 'last'}">${isFlying && html`<span class="unseen">Flies</span>`}</td>`
  })
  return html`<tr><th scope="row">${name}</th>${cells}</tr>`
}
