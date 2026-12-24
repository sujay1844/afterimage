import { isElement, isTag } from '../shared/dom.ts'
import { hookAfter, hookSetter } from './hooks.ts'
import type { Recording, View } from './record.ts'

const STATE_ATTRIBUTES = new Set(['value', 'checked', 'selected', 'open'])
/** Only keys that act on the page. Keys that type something are never recorded. */
const ACTION_KEYS = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

export function watchInputs({ serializer, send, listen, flushNow }: Recording) {
  const { mirror, privacy } = serializer
  const lastValues = new WeakMap<Element, string>()

  const sendState = (element: Element, byUser?: true) => {
    if (isTag(element, 'select')) {
      // Selecting an option clears the others, unless the select allows several.
      for (const option of element.multiple ? element.options : element.selectedOptions) sendState(option, byUser)
      if (element.multiple || element.selectedIndex !== -1) return
    }
    if (privacy.isBlocked(element) || privacy.isInsideBlock(element)) return
    const id = mirror.getId(element)
    const state = id === undefined ? undefined : serializer.state(element)
    if (id === undefined || !state) return
    // Frameworks write the same value back after each keystroke.
    if (state.value !== undefined && lastValues.get(element) === state.value) return
    if (state.value !== undefined) lastValues.set(element, state.value)
    send({ type: 'input', id, state, byUser })
  }

  return {
    /** Until a field is edited, its attribute still decides its value. */
    afterMutations(records: MutationRecord[]) {
      for (const { attributeName, target } of records) {
        if (attributeName && STATE_ATTRIBUTES.has(attributeName)) sendState(target as Element)
        const element = isElement(target) ? target : target.parentElement
        if (!attributeName && element && isTag(element, 'textarea')) sendState(element)
      }
    },

    watchDocument(document: Document, view: View): (() => void)[] {
      listen(document, 'input', (event) => {
        const target = event.composedPath()[0] as Element
        if (!(target as HTMLElement).isContentEditable && !(isTag(target, 'input') && target.type === 'file')) {
          return sendState(target, true)
        }
        // These have no state to send, only the fact that the user changed them.
        flushNow()
        const id = mirror.getId(target)
        if (id !== undefined && !privacy.isBlocked(target)) send({ type: 'input', id, state: {}, byUser: true })
      })
      // Opening a popover changes nothing in the DOM.
      listen(document, 'toggle', ({ target }) => isElement(target as Node) && sendState(target as Element))
      listen(document, 'reset', ({ target }) => {
        // The event fires before the fields are reset.
        setTimeout(() => Array.from((target as HTMLFormElement).elements, (element) => sendState(element)))
      })
      listen(document, 'focusin', (event) => {
        const id = mirror.getId(event.composedPath()[0] as Node)
        if (id !== undefined) send({ type: 'focus', id })
      })
      listen<FocusEvent>(document, 'focusout', ({ relatedTarget }) => {
        if (!relatedTarget) send({ type: 'focus', id: null })
      })
      listen<KeyboardEvent>(document, 'keydown', (event) => {
        const target = event.composedPath()[0] as Node
        // Enter also confirms a suggestion of the keyboard, and Shift+Enter starts a new line.
        const isAction = ACTION_KEYS.has(event.key) && !event.isComposing && !(event.key === 'Enter' && event.shiftKey)
        const id = isElement(target) && isAction ? mirror.getId(target) : undefined
        if (id !== undefined) send({ type: 'key', id, key: event.key })
      })

      // Setting a property from JavaScript fires no event.
      const onSet = (element: Element) => sendState(element)
      const { HTMLInputElement, HTMLTextAreaElement } = view
      return [
        hookSetter(HTMLInputElement.prototype, 'value', onSet),
        hookSetter(HTMLInputElement.prototype, 'checked', onSet),
        hookSetter(HTMLTextAreaElement.prototype, 'value', onSet),
        hookSetter(view.HTMLSelectElement.prototype, 'value', onSet),
        hookSetter(view.HTMLSelectElement.prototype, 'selectedIndex', onSet),
        hookSetter(view.HTMLOptionElement.prototype, 'selected', onSet),
        hookAfter(HTMLInputElement.prototype, 'setRangeText', onSet),
        hookAfter(HTMLInputElement.prototype, 'stepUp', onSet),
        hookAfter(HTMLInputElement.prototype, 'stepDown', onSet),
        hookAfter(HTMLTextAreaElement.prototype, 'setRangeText', onSet),
      ]
    },
  }
}
