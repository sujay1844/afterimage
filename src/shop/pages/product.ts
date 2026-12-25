import { drawProduct } from '../art.ts'
import { formatPrice, getCart, updateCart, withAdded } from '../cart.ts'
import { openDrawer } from '../drawer.ts'
import { createPage, find, html, type Markup, render } from '../html.ts'
import type { Page } from '../main.ts'
import { dayScale } from '../parts.ts'
import { CATEGORIES, type Option, type Product, type Review } from '../products.ts'
import type { QuantityPicker } from '../quantity-picker.ts'
import { linkTo } from '../router.ts'

const MAX_RATING = 5

export function productPage(product: Product): Page {
  const { name, options, reviews } = product
  const element = createPage(
    'product',
    html`<nav class="trail" aria-label="You are here"><a href="${linkTo()}">All coffee</a> <span>${CATEGORIES[product.category]}</span></nav>
      <div class="product">
        <div class="product-picture"></div>
        <div class="product-text">
          <h1 tabindex="-1">${name}</h1>
          <p class="product-price"><span class="price">${formatPrice(product.price)}</span> ${dayScale(product)}</p>
          <p>${product.description}</p>
          <form>
            <fieldset class="options">
              <legend>${product.choice}</legend>
              ${options.map(optionChoice)}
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
        <h2 id="reviews-title">From people who drank it</h2>
        <ul class="reviews" tabindex="0" aria-labelledby="reviews-title">${reviews.map(reviewItem)}</ul>
      </section>`,
  )
  const form = find<HTMLFormElement>(element, 'form')
  const chosenOption = () => {
    const chosen = new FormData(form).get('option')
    return options.find((option) => option.name === chosen)!
  }
  const showPicture = () => {
    const option = chosenOption()
    render(find(element, '.product-picture'), drawProduct(product, option.shades, `${name}, ${option.name}`))
  }

  showPicture()
  find(form, '.options').addEventListener('change', showPicture)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const { value: quantity } = find<QuantityPicker>(form, 'quantity-picker')
    const line = { productId: product.id, option: chosenOption().name, quantity }
    updateCart({ lines: withAdded(getCart().lines, line) })
    openDrawer(line)
  })
  return { title: name, element }
}

function optionChoice({ name, shades }: Option, index: number): Markup {
  return html`<label class="option">
    <input type="radio" name="option" value="${name}" ${index === 0 && 'checked'}>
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
