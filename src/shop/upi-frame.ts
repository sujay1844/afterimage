import { find } from './html.ts'

const UPI_ID = /^[\w.-]+@[a-z]+$/i

/** Payment details live in a frame of their own, as they do with real payment providers. */
export const UPI_DOCUMENT = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>UPI details</title>
    <style>
      * { box-sizing: border-box }
      body { margin: 0; padding: 4px; color: #2b1712; font: 16px/1.4 'Avenir Next', Avenir, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif }
      label { display: block; margin-bottom: 6px; font-weight: 600 }
      input { width: 100%; height: 48px; padding: 0 12px; border: 2px solid #2b1712; border-radius: 0; background: #fff; color: inherit; font: inherit }
      input::placeholder { color: #7a6a64 }
      input:hover { background: #f6f8f2 }
      input:focus-visible { outline: 3px solid #0b7a4b; outline-offset: 1px }
      input[aria-invalid] { border-color: #c2201a }
    </style>
  </head>
  <body>
    <label for="upi-id">UPI ID</label>
    <input id="upi-id" type="text" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="name@bank" maxlength="50" required>
  </body>
</html>`

export function fillTestUpi(frame: HTMLIFrameElement): void {
  const input = inputOf(frame)
  input.value = 'test@bank'
  input.removeAttribute('aria-invalid')
}

/** Marks the field if it needs attention, and returns it. */
export function checkUpi(frame: HTMLIFrameElement): HTMLInputElement | null {
  const input = inputOf(frame)
  if (UPI_ID.test(input.value.trim())) {
    input.removeAttribute('aria-invalid')
    return null
  }
  input.setAttribute('aria-invalid', 'true')
  return input
}

/** Enter in a frame does not submit the form around it. */
export function onUpiEnter(frame: HTMLIFrameElement, submit: () => void): void {
  frame.addEventListener('load', () => {
    frame.contentDocument!.addEventListener('keydown', ({ key }) => {
      if (key === 'Enter') submit()
    })
  })
}

function inputOf(frame: HTMLIFrameElement): HTMLInputElement {
  return find(frame.contentDocument!, '#upi-id')
}
