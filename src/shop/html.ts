/** Markup that is safe to insert, because every value in it was escaped. */
export type Markup = { readonly markup: string }
type Value = string | number | false | null | undefined | Markup | readonly Value[]

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

export function html(strings: TemplateStringsArray, ...values: Value[]): Markup {
  return { markup: String.raw({ raw: strings }, ...values.map(toMarkup)) }
}

export function render(target: Element, { markup }: Markup): void {
  target.innerHTML = markup
}

export function createPage(name: string, content: Markup): HTMLElement {
  const page = document.createElement('div')
  page.className = `page ${name}-page`
  render(page, content)
  return page
}

export function find<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector)
  if (!element) throw new Error(`Nothing matches ${selector}`)
  return element
}

function toMarkup(value: Value): string {
  if (value === false || value === null || value === undefined) return ''
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value.replace(/[&<>"]/g, (character) => ENTITIES[character]!)
  if ('markup' in value) return value.markup
  return value.map(toMarkup).join('')
}
