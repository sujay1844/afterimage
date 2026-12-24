import { find } from './html.ts'

const FIELDS = {
  number: { label: 'Card number', autocomplete: 'cc-number', pattern: /^\d{12,19}$/, example: '4242 4242 4242 4242' },
  expiry: { label: 'Expiry date', autocomplete: 'cc-exp', pattern: /^(0[1-9]|1[0-2])\/?\d{2}$/, example: '12/34' },
  code: { label: 'Security code', autocomplete: 'cc-csc', pattern: /^\d{3,4}$/, example: '123' },
}
type FieldName = keyof typeof FIELDS
const NAMES = Object.keys(FIELDS) as FieldName[]

/** Card details live in a frame of their own, as they do with real payment providers. */
export const CARD_DOCUMENT = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Card details</title>
    <style>
      * { box-sizing: border-box }
      body { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0; padding: 4px; color: #12263a; font: 16px/1.4 'Avenir Next', Avenir, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif }
      div:first-child { grid-column: 1 / -1 }
      label { display: block; margin-bottom: 6px; font-weight: 600 }
      input { width: 100%; height: 48px; padding: 0 12px; border: 2px solid #12263a; border-radius: 0; background: #fff; color: inherit; font: inherit; font-variant-numeric: tabular-nums }
      input::placeholder { color: #667a87 }
      input:hover { background: #f1f7f9 }
      input:focus-visible { outline: 3px solid #2148c7; outline-offset: 1px }
      input[aria-invalid] { border-color: #c2201a }
    </style>
  </head>
  <body>${NAMES.map(createField).join('')}</body>
</html>`

export function fillTestCard(frame: HTMLIFrameElement): void {
  for (const name of NAMES) {
    const input = inputOf(frame, name)
    input.value = FIELDS[name].example
    input.removeAttribute('aria-invalid')
  }
}

/** Marks the fields that need attention, and returns the first of them. */
export function checkCard(frame: HTMLIFrameElement): { input: HTMLInputElement; label: string } | null {
  const invalid = NAMES.filter((name) => {
    const input = inputOf(frame, name)
    const isValid = FIELDS[name].pattern.test(input.value.replace(/\s/g, ''))
    if (isValid) input.removeAttribute('aria-invalid')
    else input.setAttribute('aria-invalid', 'true')
    return !isValid
  })
  const first = invalid[0]
  return first ? { input: inputOf(frame, first), label: FIELDS[first].label.toLowerCase() } : null
}

/** Enter in a frame does not submit the form around it. */
export function onCardEnter(frame: HTMLIFrameElement, submit: () => void): void {
  frame.addEventListener('load', () => {
    frame.contentDocument!.addEventListener('keydown', ({ key }) => {
      if (key === 'Enter') submit()
    })
  })
}

function inputOf(frame: HTMLIFrameElement, name: FieldName): HTMLInputElement {
  return find(frame.contentDocument!, `#card-${name}`)
}

function createField(name: FieldName): string {
  const { label, autocomplete, example } = FIELDS[name]
  const placeholder = name === 'expiry' ? 'MM/YY' : example.replace(/\d/g, '0')
  return `<div>
    <label for="card-${name}">${label}</label>
    <input id="card-${name}" type="text" inputmode="numeric" autocomplete="${autocomplete}" placeholder="${placeholder}" maxlength="23" required>
  </div>`
}
