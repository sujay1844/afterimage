import { MAX_QUANTITY } from './cart.ts'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  :host { display: inline-grid; grid-template-columns: 44px 40px 44px; align-items: center; border: 2px solid #2b1712; background: #fff }
  button { height: 44px; padding: 0; border: 0; background: none; color: #2b1712; font: inherit; font-size: 24px; line-height: 1; cursor: pointer }
  button:hover:not(:disabled) { background: #ffc421 }
  button:active:not(:disabled) { background: #f0b000 }
  button:focus-visible { outline: 3px solid #0b7a4b; outline-offset: 2px }
  button:disabled { color: #a99e99; cursor: default }
  output { font-weight: 700; text-align: center; font-variant-numeric: tabular-nums }
`)

/** Emits "change" when the visitor picks another quantity. */
export class QuantityPicker extends HTMLElement {
  private readonly root = this.attachShadow({ mode: 'open' })
  private readonly less = createButton('−')
  private readonly output = document.createElement('output')
  private readonly more = createButton('+')

  constructor() {
    super()
    this.root.adoptedStyleSheets = [sheet]
    this.root.append(this.less, this.output, this.more)
    this.less.addEventListener('click', () => this.pick(this.value - 1))
    this.more.addEventListener('click', () => this.pick(this.value + 1))
  }

  get value(): number {
    return Number(this.getAttribute('value') ?? 1)
  }

  connectedCallback(): void {
    const label = this.getAttribute('label') ?? 'item'
    this.less.setAttribute('aria-label', `One less ${label}`)
    this.more.setAttribute('aria-label', `One more ${label}`)
    this.output.setAttribute('aria-label', `Quantity of ${label}`)
    this.update()
  }

  /** The cart replaces its pickers with every change, and keyboard users should not lose their place. */
  focusLike(previous: Element): void {
    const wasLess = previous.getAttribute('aria-label') === this.less.getAttribute('aria-label')
    const [same, other] = wasLess ? [this.less, this.more] : [this.more, this.less]
    const button = same.disabled ? other : same
    button.focus()
  }

  private pick(value: number): void {
    this.setAttribute('value', String(value))
    this.update()
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  private update(): void {
    this.output.textContent = String(this.value)
    this.less.disabled = this.value <= 1
    this.more.disabled = this.value >= MAX_QUANTITY
  }
}

customElements.define('quantity-picker', QuantityPicker)

function createButton(text: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = text
  return button
}
