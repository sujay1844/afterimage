import { isFixed } from './bugs.ts'

/** Only index.html exists, so the page is a query parameter. */
export function linkTo(page?: string, id?: string): string {
  const query = [page && `page=${page}`, id && `id=${id}`, isFixed && 'fixed'].filter(Boolean).join('&')
  return query ? `${location.pathname}?${query}` : location.pathname
}

export function startRouter(show: (params: URLSearchParams) => void): void {
  const showCurrent = () => show(new URLSearchParams(location.search))
  document.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a')
    if (!link || !isPlainClick(event) || !staysInShop(link)) return
    event.preventDefault()
    navigate(link.href)
  })
  window.addEventListener('popstate', showCurrent)
  window.addEventListener('shop:navigate', showCurrent)
  showCurrent()
}

export function navigate(href: string): void {
  history.pushState(null, '', href)
  window.dispatchEvent(new Event('shop:navigate'))
  window.scrollTo({ top: 0, behavior: 'instant' })
  document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
}

function isPlainClick({ button, metaKey, ctrlKey, shiftKey, altKey }: MouseEvent): boolean {
  return button === 0 && !metaKey && !ctrlKey && !shiftKey && !altKey
}

function staysInShop({ origin, pathname, target }: HTMLAnchorElement): boolean {
  return origin === location.origin && pathname === location.pathname && !target
}
