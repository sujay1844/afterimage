import { find, html, render } from './html.ts'

const DURATION = 5000

let timer: ReturnType<typeof setTimeout> | undefined

export function showToast(message: string, action: { label: string; run: () => void }): void {
  const container = find(document, '#toasts')
  const hide = () => {
    clearTimeout(timer)
    container.replaceChildren()
  }

  hide()
  render(container, html`<div class="toast"><span>${message}</span><button type="button">${action.label}</button></div>`)
  find(container, 'button').addEventListener('click', () => {
    hide()
    action.run()
  })
  timer = setTimeout(hide, DURATION)
}
