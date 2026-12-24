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

/** The only attributes that keep their value in a masked area. They are about layout, not content. */
const HARMLESS_ATTRIBUTES = new Set(
  `class id type role style width height dir lang hidden tabindex slot part open popover disabled readonly required
  checked selected multiple size rows cols wrap colspan rowspan span align valign border cellpadding cellspacing start
  reversed media rel for contenteditable aria-hidden aria-expanded aria-selected aria-checked aria-disabled aria-current
  aria-pressed aria-haspopup aria-modal aria-level aria-orientation aria-controls aria-labelledby aria-describedby
  data-replay-mask data-replay-unmask data-replay-block`.split(/\s+/),
)
/** Drawings have too many attributes to list, and only these can hold content. */
const SVG_CONTENT = /^(data-|aria-|on)|href$|^(title|desc)$/
export const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/g
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const ALWAYS_SECRET = /password|cc-|one-time-code/
const BUTTON_TYPES = new Set(['button', 'submit', 'reset', 'image'])
const SECRET_PARAMETER =
  /token|key|secret|pass|code|auth|session|signature|jwt|sid|mail|phone|tel|name|user|address|birth|card|iban|search|query|^(q|s|term|text|msg|message)$/i
/** Values that look like something a person wrote, or like a credential. Ids and page names look different. */
const SECRET_VALUE = /[\s@]|^.{41,}$/

/** Decides what may leave the browser. Nothing it hides is ever sent. */
export class Privacy {
  private readonly maskInputs: boolean
  private readonly unmask: string
  private readonly mask: string
  private readonly block: string
  /** Fields that were secret once. A button that reveals a password turns it into a text field. */
  private readonly secrets = new WeakSet<Element>()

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

  /** Whether the element was typed or pasted into editable text, like a link or a picture in a message. */
  isTyped(element: Element): boolean {
    const parent = element.parentElement as HTMLElement | null
    return Boolean(parent?.isContentEditable) && this.hidesField(parent!)
  }

  attribute(element: Element, name: string, value: string, isMasked: boolean): string {
    // The document in the frame is recorded on its own.
    if (name === 'srcdoc') return ''
    const isField = isTag(element, 'input') || element.localName.includes('-')
    if (name === 'value' && isField) return this.fieldValue(element, value, isMasked)
    if (!isMasked) return value
    const isHarmless = element.namespaceURI === SVG_NAMESPACE ? !SVG_CONTENT.test(name) : HARMLESS_ATTRIBUTES.has(name)
    if (!isHarmless) return ''
    return name === 'style' ? value.replace(CSS_URL, 'none') : value
  }

  fieldValue(element: Element, value: string, isMasked: boolean): string {
    if (isTag(element, 'input') && this.isSecret(element)) return value && '••••••••'
    if (isTag(element, 'input') && BUTTON_TYPES.has(element.type)) return isMasked ? hide(value) : value
    return isMasked || this.hidesField(element) ? hide(value) : value
  }

  hidesField(element: Element): boolean {
    return this.maskInputs && !element.closest(this.unmask)
  }

  private isSecret(input: HTMLInputElement): boolean {
    if (ALWAYS_SECRET.test(`${input.type} ${input.autocomplete}`)) this.secrets.add(input)
    return this.secrets.has(input)
  }
}

/** Keeps the length and the spaces, so that the masked text still lays out like the original. */
function hide(text: string): string {
  return text.replace(/\S/g, '•')
}

/** Removes values from a URL that are likely to be private. */
export function redactUrl(value: string, base: string): string {
  const url = URL.parse(value, base)
  if (!url) return value
  url.username = ''
  url.password = ''
  for (const [name, content] of [...url.searchParams]) {
    if (SECRET_PARAMETER.test(name) || SECRET_VALUE.test(content)) url.searchParams.set(name, 'redacted')
  }
  if (SECRET_PARAMETER.test(url.hash) || SECRET_VALUE.test(url.hash)) url.hash = ''
  return url.href
}
