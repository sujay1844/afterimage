import { createPage, html } from '../html.ts'
import type { Page } from '../main.ts'
import { linkTo } from '../router.ts'

export function missingPage(): Page {
  const element = createPage(
    'message',
    html`<h1 tabindex="-1">We ran out of this one</h1>
      <p>There is nothing at this address. The coffee is all still here, though.</p>
      <a class="button" href="${linkTo()}">Back to the coffee</a>`,
  )
  return { title: 'Not found', element }
}
