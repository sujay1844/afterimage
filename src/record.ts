import { Mirror } from './mirror'
import { toDomChanges } from './mutations'
import { isElement, isTag, readCss, readState, snapshot, toAbsoluteCss } from './snapshot'
import type { DomChanges, EventData, RecordedEvent } from './types'

const SCROLL_INTERVAL = 100
const MOUSE_SAMPLE_INTERVAL = 50
const MOUSE_SEND_INTERVAL = 500
/** Chrome prints "border: 1px solid var(--c); border-bottom: 0" with blanks in place of the first border. */
const LOST_VALUE = /[\w-]+: ;/

/** Records the document until the returned function is called. */
export function record(source: Document, emit: (event: RecordedEvent) => void): () => void {
  const view = source.defaultView!
  const mirror = new Mirror()
  const cleanups: (() => void)[] = []
  let stopped = false

  const send = (event: EventData) => emit({ ...event, timestamp: Date.now() })

  const listen = <E extends Event>(target: EventTarget, type: string, handler: (event: E) => void) => {
    const options = { capture: true, passive: true }
    target.addEventListener(type, handler as EventListener, options)
    cleanups.push(() => target.removeEventListener(type, handler as EventListener, options))
  }

  recordMutations()
  recordStylesheets()
  recordInputs()
  recordScroll()
  recordPointer()
  listen(view, 'resize', () => send({ type: 'resize', width: view.innerWidth, height: view.innerHeight }))

  return () => {
    cleanups.forEach((cleanup) => cleanup())
    stopped = true
  }

  function recordMutations() {
    const handle = (records: MutationRecord[]) => {
      const changes = toDomChanges(records, source, mirror)
      if (Object.values(changes).some((list) => list.length > 0)) send({ type: 'mutation', ...changes })
    }
    const observer = new view.MutationObserver(handle)
    observer.observe(source, { subtree: true, childList: true, attributes: true, characterData: true })
    cleanups.push(() => {
      handle(observer.takeRecords())
      observer.disconnect()
    })
    send({
      type: 'snapshot',
      snapshot: snapshot(source, mirror),
      width: view.innerWidth,
      height: view.innerHeight,
    })
  }

  /** Changes to a stylesheet's rules are not DOM changes, so the observer never sees them. */
  function recordStylesheets() {
    const sendLinkedCss = async (link: HTMLLinkElement) => {
      const css = readCss(link)
      if (css === undefined) return
      const complete = LOST_VALUE.test(css) ? ((await fetchCss(link.href)) ?? css) : css
      const id = mirror.getId(link)
      if (id !== undefined && !stopped) send({ type: 'mutation', ...NO_CHANGES, styles: [{ id, css: complete }] })
    }
    listen(source, 'load', ({ target }) => {
      if (isTag(target as Element, 'link')) sendLinkedCss(target as HTMLLinkElement)
    })
    for (const link of source.querySelectorAll('link')) {
      if (LOST_VALUE.test(readCss(link) ?? '')) sendLinkedCss(link)
    }

    const sendRule = (sheet: CSSStyleSheet, index: number, rule: string | null) => {
      const id = sheet.ownerNode ? mirror.getId(sheet.ownerNode) : undefined
      if (id === undefined) return
      const base = sheet.href ?? source.baseURI
      send({ type: 'rule', id, index, rule: rule === null ? null : toAbsoluteCss(rule, base) })
    }
    const prototype = view.CSSStyleSheet.prototype
    const { insertRule, deleteRule } = prototype
    prototype.insertRule = function (rule, index = 0) {
      const result = insertRule.call(this, rule, index)
      sendRule(this, index, rule)
      return result
    }
    prototype.deleteRule = function (index) {
      deleteRule.call(this, index)
      sendRule(this, index, null)
    }
    cleanups.push(() => Object.assign(prototype, { insertRule, deleteRule }))
  }

  function recordInputs() {
    const lastValues = new WeakMap<Element, string>()

    const sendState = (element: Element) => {
      if (isTag(element, 'select')) {
        // Selecting an option clears the others, unless the select allows several.
        for (const option of element.multiple ? element.options : element.selectedOptions) sendState(option)
        return
      }
      const id = mirror.getId(element)
      const state = readState(element)
      if (id === undefined || !state) return
      // Frameworks write the same value back after each keystroke.
      if (state.value !== undefined && lastValues.get(element) === state.value) return
      if (state.value !== undefined) lastValues.set(element, state.value)
      send({ type: 'input', id, state })
    }

    listen(source, 'input', ({ target }) => sendState(target as Element))
    listen(source, 'reset', ({ target }) => {
      // The event fires before the fields are reset.
      setTimeout(() => Array.from((target as HTMLFormElement).elements, sendState))
    })

    // Until a field is edited, its attribute still decides its value.
    const observer = new view.MutationObserver((records) => {
      for (const { target } of records) sendState(target as Element)
    })
    observer.observe(source, { subtree: true, attributeFilter: ['value', 'checked', 'selected'] })
    cleanups.push(() => observer.disconnect())

    // Setting a property from JavaScript fires no event.
    const { HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, HTMLOptionElement } = view
    cleanups.push(
      hookSetter(HTMLInputElement.prototype, 'value', sendState),
      hookSetter(HTMLInputElement.prototype, 'checked', sendState),
      hookSetter(HTMLTextAreaElement.prototype, 'value', sendState),
      hookSetter(HTMLSelectElement.prototype, 'value', sendState),
      hookSetter(HTMLSelectElement.prototype, 'selectedIndex', sendState),
      hookSetter(HTMLOptionElement.prototype, 'selected', sendState),
    )
  }

  function recordScroll() {
    const sendScroll = (node: Node) => {
      const id = mirror.getId(node)
      const element = isElement(node) ? node : source.scrollingElement
      if (id === undefined || !element) return
      send({ type: 'scroll', id, x: element.scrollLeft, y: element.scrollTop })
    }

    const isScrolled = (element: Element) => element.scrollTop !== 0 || element.scrollLeft !== 0
    if (source.scrollingElement && isScrolled(source.scrollingElement)) sendScroll(source)
    for (const element of source.querySelectorAll('body *')) if (isScrolled(element)) sendScroll(element)

    const scrolled = new Set<Node>()
    listen(source, 'scroll', ({ target }) => scrolled.add(target as Node))
    every(SCROLL_INTERVAL, () => {
      scrolled.forEach(sendScroll)
      scrolled.clear()
    })
  }

  function recordPointer() {
    let points: { x: number; y: number; time: number }[] = []
    listen<MouseEvent>(source, 'mousemove', ({ clientX, clientY }) => {
      const time = Date.now()
      if (time - (points.at(-1)?.time ?? 0) >= MOUSE_SAMPLE_INTERVAL) points.push({ x: clientX, y: clientY, time })
    })
    every(MOUSE_SEND_INTERVAL, () => {
      if (points.length === 0) return
      const now = Date.now()
      send({ type: 'mouse', points: points.map(({ x, y, time }) => [x, y, now - time]) })
      points = []
    })
    listen<MouseEvent>(source, 'click', ({ target, clientX, clientY }) => {
      const id = mirror.getId(target as Node)
      if (id !== undefined) send({ type: 'click', id, x: clientX, y: clientY })
    })
  }

  function every(interval: number, run: () => void) {
    const timer = setInterval(run, interval)
    cleanups.push(() => {
      clearInterval(timer)
      run()
    })
  }
}

/** Resolves to undefined when the network or the page's security policy blocks the request. */
async function fetchCss(url: string): Promise<string | undefined> {
  const response = await fetch(url, { cache: 'force-cache' }).catch(() => undefined)
  return response?.ok ? toAbsoluteCss(await response.text(), url) : undefined
}

const NO_CHANGES: DomChanges = { removes: [], adds: [], attributes: [], texts: [], styles: [] }

function hookSetter<T extends object>(prototype: T, key: keyof T, afterSet: (element: T) => void): () => void {
  const original = Object.getOwnPropertyDescriptor(prototype, key)!
  Object.defineProperty(prototype, key, {
    ...original,
    set(value) {
      original.set!.call(this, value)
      afterSet(this)
    },
  })
  return () => Object.defineProperty(prototype, key, original)
}
