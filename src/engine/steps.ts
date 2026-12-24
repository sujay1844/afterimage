import type { ConsoleLevel, RecordedEvent } from '../shared/types.ts'
import { accessibleName, locate, type Locator } from './locator.ts'
import { INTERACTIVE_ROLES, labelOf } from './insights.ts'
import { descend, type PageNode, type VirtualPage } from './page.ts'
import { fullTextOf } from './text.ts'

type Target = { target: Locator; label: string }

/** One line in the story of a session: something the user did, or something the page did. */
export type Step = { at: number } & (
  /** A page was loaded, or the page changed its own address. */
  | { kind: 'navigate'; url: string; title: string; isLoad: boolean; back?: number }
  | ({ kind: 'click' } & Target)
  | ({ kind: 'fill'; value: string; inputType: string } & Target)
  | ({ kind: 'check'; isChecked: boolean } & Target)
  | ({ kind: 'select'; options: string[] } & Target)
  | ({ kind: 'upload' } & Target)
  | ({ kind: 'press'; key: string } & Target)
  | { kind: 'console'; level: ConsoleLevel; text: string }
  | { kind: 'error'; message: string; stack?: string }
  | { kind: 'request'; method: string; url: string; status: number; duration: number }
)

/** One click can reach us several times, for instance through a label. Those arrive within this time. */
const SAME_ACTION = 100
const TEXT_FIELDS = new Set(['text', 'email', 'tel', 'url', 'search', 'number', 'password', 'date', 'time'])
const IGNORED_KEYS = new Set(['Tab'])
const USER_STEPS = new Set<Step['kind']>(['click', 'fill', 'check', 'select', 'upload', 'press'])

/** Turns raw events into steps. Has to see each event after the page has. */
export class StepReader {
  readonly steps: Step[] = []
  private readonly page: VirtualPage
  private isFirstPage = true
  /** Which field the last fill step was about, so that typing one word is not many steps. */
  private filling: { step: Extract<Step, { kind: 'fill' }>; id: number } | null = null
  private lastTarget: number | null = null

  constructor(page: VirtualPage) {
    this.page = page
  }

  read(event: RecordedEvent): void {
    const { timestamp: at } = event
    switch (event.type) {
      case 'snapshot':
        return this.markLoad(at)
      case 'navigate':
        this.filling = null
        return this.add({ at, kind: 'navigate', url: event.url, title: event.title, isLoad: false, back: event.back })
      case 'click':
        if (!event.byPage) this.click(event.id, at)
        return
      case 'input':
        if (event.byUser) this.input(event.id, at)
        return
      case 'key':
        return this.key(event.id, event.key, at)
      case 'console':
        return this.add({ at, kind: 'console', level: event.level, text: event.text })
      case 'error':
        return this.add({ at, kind: 'error', message: event.message, stack: event.stack })
      case 'request': {
        const { method, url, status, duration } = event
        return this.add({ at, kind: 'request', method, url, status, duration })
      }
    }
  }

  private add(step: Step): void {
    this.steps.push(step)
  }

  /** The recorder reports the address first, and then the page. */
  private markLoad(at: number): void {
    const step = this.steps.findLast(({ kind }) => kind === 'navigate')
    if (step?.kind === 'navigate' && (this.isFirstPage || at - step.at < 5000)) step.isLoad = true
    this.isFirstPage = false
    this.filling = null
  }

  private click(id: number, at: number): void {
    const node = clickable(this.page.get(id))
    if (!node || node.tagName === 'select' || node.tagName === 'option') return
    // Clicking a label also clicks its field.
    if (isTextField(node)) this.dropClicks(at)
    const previous = this.steps.findLast(({ kind }) => USER_STEPS.has(kind))
    // Pressing Enter in a form also clicks its button.
    if (previous?.kind === 'press' && previous.key === 'Enter' && at - previous.at < SAME_ACTION) return
    this.filling = null
    this.lastTarget = node.id
    this.add({ at, kind: 'click', ...targetOf(node) })
  }

  private input(id: number, at: number): void {
    const node = this.page.get(id)
    if (!node) return
    if (node.tagName === 'option') {
      const select = ancestor(node, 'select')
      if (select) this.select(select, at)
      return
    }
    if (node.attributes.type === 'file') return this.add({ at, kind: 'upload', ...targetOf(node) })
    if (node.attributes.type === 'checkbox' || node.attributes.type === 'radio') {
      this.dropClicks(at)
      return this.add({ at, kind: 'check', isChecked: node.state?.checked ?? false, ...targetOf(node) })
    }

    // Editable text has no value of its own.
    const value = node.state?.value ?? fullTextOf(node)
    if (this.filling?.id === id) {
      this.filling.step.value = value
      return
    }
    // Filling in a field clicks it first.
    if (this.steps.at(-1)?.kind === 'click' && this.lastTarget === id) this.steps.pop()
    const inputType = [node.attributes.type ?? node.tagName, node.attributes.autocomplete].filter(Boolean).join(' ')
    const step = { at, kind: 'fill', value, inputType, ...targetOf(node) } as const
    this.filling = { step, id }
    this.add(step)
  }

  /** Each option that changes is an event of its own, but choosing several is one step. */
  private select(node: PageNode, at: number): void {
    const chosen = [...descend(node)].filter(({ tagName, state }) => tagName === 'option' && state?.selected)
    const step = { at, kind: 'select', options: chosen.map((option) => accessibleName(option)), ...targetOf(node) } as const
    const previous = this.steps.at(-1)
    if (previous?.kind === 'select' && this.lastTarget === node.id && at - previous.at < SAME_ACTION) this.steps.pop()
    this.lastTarget = node.id
    this.add(step)
  }

  private key(id: number, key: string, at: number): void {
    const node = this.page.get(id)
    if (!node || IGNORED_KEYS.has(key)) return
    // On a button, Enter arrives as a click as well.
    if (key === 'Enter' && !isTextField(node)) return
    // Within a field, arrows only move the caret or change what the field reports by itself.
    if (key.startsWith('Arrow') && ['input', 'textarea', 'select'].includes(node.tagName)) return
    this.filling = null
    this.add({ at, kind: 'press', key, ...targetOf(node) })
  }

  private dropClicks(at: number): void {
    while (this.steps.at(-1)?.kind === 'click' && at - this.steps.at(-1)!.at < SAME_ACTION) this.steps.pop()
  }
}

function targetOf(node: PageNode): Target {
  return { target: locate(node), label: accessibleName(node).slice(0, 80) || labelOf(node) }
}

/** The control that was meant, if the click landed on something inside one. */
function clickable(node: PageNode | undefined): PageNode | undefined {
  for (let current = node ?? null; current; current = current.parent) {
    const { tagName, attributes, type } = current
    if (['button', 'a', 'summary', 'input', 'select', 'label'].includes(tagName)) return current
    if (INTERACTIVE_ROLES.has(attributes.role ?? '')) return current
    if (type === 'document') break
  }
  return node
}

function isTextField({ tagName, attributes }: PageNode): boolean {
  return tagName === 'textarea' || (tagName === 'input' && TEXT_FIELDS.has(attributes.type ?? 'text'))
}

function ancestor(node: PageNode, tagName: string): PageNode | null {
  let current = node.parent
  while (current && current.tagName !== tagName) current = current.parent
  return current
}
