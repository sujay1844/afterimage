import { drawHero, drawProduct } from '../art.ts'
import { formatPrice } from '../cart.ts'
import { createPage, find, html, type Markup } from '../html.ts'
import type { Page } from '../main.ts'
import { dayScale, HOURS } from '../parts.ts'
import { CATEGORIES, type Product, PRODUCTS } from '../products.ts'
import { linkTo } from '../router.ts'

const SIGNS = [
  'Milk has come',
  'Stuck at Silk Board',
  'Stand-up ran long',
  'After meals',
  'It is raining',
  'Deploying',
  'Production is down',
]

export function homePage(): Page {
  const element = createPage(
    'home',
    html`<section class="hero" aria-labelledby="hero-title">
        <div class="hero-text">
          <h1 id="hero-title" tabindex="-1">Coffee for the day you are having</h1>
          <p>We roast and grind it in Malleshwaram every morning. Every powder says which part of the day it suits, so you can stop guessing.</p>
          <button type="button" class="button" data-action="show-shelf">See the coffee</button>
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
      <section class="day-section" aria-labelledby="day-title">
        <div>
          <h2 id="day-title">What to brew when</h2>
          <p>Look at the clock, find the column, pick a powder. Exceptions are made for on-call.</p>
        </div>
        ${dayTable()}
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
    if (action === 'show-shelf') find(element, '.shelf').scrollIntoView()
  })
  return { title: 'Coffee for the day you are having', element }
}

function filterButton(category: string, name: string, isPressed = false): Markup {
  return html`<button type="button" data-filter="${category}" aria-pressed="${String(isPressed)}">${name}</button>`
}

function card(product: Product): Markup {
  return html`<li class="card" data-category="${product.category}">
    ${drawProduct(product, product.options[0]!.shades)}
    <h3><a href="${linkTo('product', product.id)}">${product.name}</a></h3>
    <span class="price">${formatPrice(product.price)}</span>
    <p>${product.summary}</p>
    ${dayScale(product)}
  </li>`
}

function dayTable(): Markup {
  return html`<div class="day-table" role="region" aria-labelledby="day-title" tabindex="0">
    <table>
      <thead>
        <tr>
          <th scope="col">Powder</th>
          ${HOURS.map((hour, index) => html`<th scope="col"><b>${hour}</b> ${SIGNS[index]}</th>`)}
        </tr>
      </thead>
      <tbody>${PRODUCTS.map(dayRow)}</tbody>
    </table>
  </div>`
}

function dayRow({ name, hours }: Product): Markup | null {
  if (!hours) return null
  const [from, to] = hours
  const cells = HOURS.map((_, index) => {
    const isGood = index + 1 >= from && index + 1 <= to
    return html`<td class="${isGood && 'good'} ${index + 1 === to && 'last'}">${isGood && html`<span class="unseen">Good</span>`}</td>`
  })
  return html`<tr><th scope="row">${name}</th>${cells}</tr>`
}
