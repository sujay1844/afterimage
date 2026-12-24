import { isElement, isTag, parentAcrossRoots } from '../shared/dom.ts'

export type PrivacyOptions = {
  /** Masks everything typed into form fields and editable text. On by default. */
  maskInputs?: boolean
  /** Fields that may be recorded even when maskInputs is on. Passwords and card numbers never are. */
  unmask?: string
  /** Masks all text inside matching elements. */
  mask?: string
  /** Replaces matching elements with an empty box of the same size. */
  block?: string
}

const MASKED_ATTRIBUTES = new Set(['value', 'placeholder', 'title', 'alt', 'aria-label', 'href', 'src', 'srcset'])
const ALWAYS_SECRET = /password|cc-|one-time-code/
const BUTTON_TYPES = new Set(['button', 'submit', 'reset', 'image'])
const SECRET_PARAMETER = /token|key|secret|pass|code|auth|session|signature|email/i

/** Decides what may leave the browser. Nothing it hides is ever sent. */
export class Privacy {
  private readonly maskInputs: boolean
  private readonly unmask: string
  private readonly mask: string
  private readonly block: string

  constructor(options: PrivacyOptions = {}) {
    this.maskInputs = options.maskInputs ?? true
    this.unmask = options.unmask ?? '[data-replay-unmask]'
    this.mask = options.mask ?? '[data-replay-mask]'
    this.block = options.block ?? '[data-replay-block]'
  }

  isBlocked(element: Element): boolean {
    return element.matches(this.block)
  }

  /** Whether the element itself starts a masked area. Its descendants are masked too. */
  startsMask(element: Element): boolean {
    return element.matches(this.mask)
  }

  isInsideMask(node: Node): boolean {
    for (let current: Node | null = node; current; current = parentAcrossRoots(current)) {
      if (isElement(current) && this.startsMask(current)) return true
    }
    return false
  }

  isInsideBlock(node: Node): boolean {
    for (let current = parentAcrossRoots(node); current; current = parentAcrossRoots(current)) {
      if (isElement(current) && this.isBlocked(current)) return true
    }
    return false
  }

  text(text: string, parent: Element | null, isMasked: boolean): string {
    if (isMasked) return hide(text)
    const isTyped = parent && (isTag(parent, 'textarea') || (parent as HTMLElement).isContentEditable)
    return isTyped && this.hidesField(parent) ? hide(text) : text
  }

  attribute(element: Element, name: string, value: string, isMasked: boolean): string {
    if (name === 'value' && isTag(element, 'input')) return this.fieldValue(element, value, isMasked)
    return isMasked && MASKED_ATTRIBUTES.has(name) ? '' : value
  }

  fieldValue(element: Element, value: string, isMasked: boolean): string {
    if (isTag(element, 'input') && isSecret(element)) return value && '••••••••'
    if (isTag(element, 'input') && BUTTON_TYPES.has(element.type)) return isMasked ? hide(value) : value
    return isMasked || this.hidesField(element) ? hide(value) : value
  }

  hidesField(element: Element): boolean {
    if (isTag(element, 'input') && isSecret(element)) return true
    return this.maskInputs && !element.closest(this.unmask)
  }
}

/** Keeps the length and the spaces, so that the masked text still lays out like the original. */
function hide(text: string): string {
  return text.replace(/\S/g, '•')
}

function isSecret(input: HTMLInputElement): boolean {
  return ALWAYS_SECRET.test(`${input.type} ${input.autocomplete}`)
}

/** Removes values that often carry credentials from a URL. */
export function redactUrl(value: string, base: string): string {
  const url = URL.parse(value, base)
  if (!url) return value
  url.username = ''
  url.password = ''
  for (const name of [...url.searchParams.keys()]) {
    if (SECRET_PARAMETER.test(name)) url.searchParams.set(name, 'redacted')
  }
  if (SECRET_PARAMETER.test(url.hash)) url.hash = ''
  return url.href
}
