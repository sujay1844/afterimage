import { drawProduct } from '../art.ts'
import { formatPrice, getCart, updateCart, withAdded } from '../cart.ts'
import { openDrawer } from '../drawer.ts'
import { createPage, find, html, type Markup, render } from '../html.ts'
import type { Page } from '../main.ts'
import { windScale } from '../parts.ts'
import { CATEGORIES, type Colour, type Product, type Review } from '../products.ts'
import type { QuantityPicker } from '../quantity-picker.ts'
import { linkTo } from '../router.ts'

const MAX_RATING = 5

export function productPage(product: Product): Page {
  const { name, colours, reviews } = product
  const element = createPage(
    'product',
    html`<nav class="trail" aria-label="You are here"><a href="${linkTo()}">All kites</a> <span>${CATEGORIES[product.category]}</span></nav>
      <div class="product">
        <div class="product-picture"></div>
        <div class="product-text">
          <h1 tabindex="-1">${name}</h1>
          <p class="product-price"><span class="price">${formatPrice(product.price)}</span> ${windScale(product)}</p>
          <p>${product.description}</p>
          <form>
            <fieldset class="colours">
              <legend>Colour</legend>
              ${colours.map(colourOption)}
            </fieldset>
            <div class="add">
              <quantity-picker value="1" label="${name}"></quantity-picker>
              <button type="submit" class="button">Add to cart</button>
            </div>
          </form>
          <ul class="facts">${product.facts.map((fact) => html`<li>${fact}</li>`)}</ul>
        </div>
      </div>
      <section aria-labelledby="reviews-title">
        <h2 id="reviews-title">From people who flew it</h2>
        <ul class="reviews" tabindex="0" aria-labelledby="reviews-title">${reviews.map(reviewItem)}</ul>
      </section>`,
  )
  const form = find<HTMLFormElement>(element, 'form')
  const chosenColour = () => {
    const chosen = new FormData(form).get('colour')
    return colours.find((colour) => colour.name === chosen)!
  }
  const showPicture = () => {
    const colour = chosenColour()
    render(find(element, '.product-picture'), drawProduct(product, colour.shades, `${name} in ${colour.name}`))
  }

  showPicture()
  find(form, '.colours').addEventListener('change', showPicture)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const { value: quantity } = find<QuantityPicker>(form, 'quantity-picker')
    const line = { productId: product.id, colour: chosenColour().name, quantity }
    updateCart({ lines: withAdded(getCart().lines, line) })
    openDrawer(line)
  })
  return { title: name, element }
}

function colourOption({ name, shades }: Colour, index: number): Markup {
  return html`<label class="colour">
    <input type="radio" name="colour" value="${name}" ${index === 0 && 'checked'}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="${shades[0]}" d="M0 0H24L0 24z" /><path fill="${shades[1]}" d="M24 0V24H0z" />
    </svg>
    ${name}
  </label>`
}

function reviewItem({ author, place, rating, text }: Review): Markup {
  const marks = Array.from({ length: MAX_RATING }, (_, index) => html`<i class="${index < rating && 'on'}"></i>`)
  return html`<li>
    <span class="rating"><span class="unseen">${rating} out of ${MAX_RATING}</span><span aria-hidden="true">${marks}</span></span>
    <p>${text}</p>
    <span class="muted">${author}, ${place}</span>
  </li>`
}
