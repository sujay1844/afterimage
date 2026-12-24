import { createPage, html } from '../html.ts'
import type { Page } from '../main.ts'
import { linkTo } from '../router.ts'

export function missingPage(): Page {
  const element = createPage(
    'message',
    html`<h1 tabindex="-1">This one flew away</h1>
      <p>There is nothing at this address. The kites are all still here, though.</p>
      <a class="button" href="${linkTo()}">Back to the kites</a>`,
  )
  return { title: 'Not found', element }
}
