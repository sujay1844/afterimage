import type { ConsoleLevel } from '../shared/types.ts'
import { hookMethod } from './hooks.ts'
import { redactUrl } from './privacy.ts'
import type { Recording } from './record.ts'

const CONSOLE_LEVELS: ConsoleLevel[] = ['log', 'info', 'warn', 'error']
const MAX_TEXT = 2000

/** Records what the page's own code did. Request and response bodies are never recorded. */
export function watchSignals({ view, source, send, listen }: Recording): () => void {
  // Whatever happens while an event is being sent is not the page's doing.
  let isSending = false
  const sendSafely: typeof send = (event) => {
    if (isSending) return
    isSending = true
    send(event)
    isSending = false
  }

  const describeUrl = (url: string) => redactUrl(url, source.baseURI)
  const sendNavigation = () =>
    sendSafely({ type: 'navigate', url: describeUrl(view.location.href), title: source.title })
  const sendRequest = (method: string, url: string, status: number, start: number) =>
    sendSafely({
      type: 'request',
      method: method.toUpperCase(),
      url: describeUrl(url),
      status,
      duration: Math.round(performance.now() - start),
    })

  sendNavigation()
  listen(view, 'popstate', sendNavigation)
  listen(view, 'hashchange', sendNavigation)
  listen<ErrorEvent>(view, 'error', ({ message, error }) => {
    if (message) sendSafely({ type: 'error', message: clip(message), stack: error?.stack && clip(error.stack) })
  })
  listen<PromiseRejectionEvent>(view, 'unhandledrejection', ({ reason }) =>
    sendSafely({ type: 'error', message: clip(describe(reason)), stack: reason?.stack && clip(reason.stack) }),
  )

  const unhooks = [
    ...(['pushState', 'replaceState'] as const).map((key) =>
      hookMethod(view.history, key, (original) =>
        function (this: History, ...args) {
          original.apply(this, args)
          // Routers set the title right after changing the URL.
          setTimeout(sendNavigation)
        },
      ),
    ),
    ...CONSOLE_LEVELS.map((level) =>
      hookMethod(view.console as Pick<Console, ConsoleLevel>, level, (original) => (...args: unknown[]) => {
        original.apply(view.console, args)
        sendSafely({ type: 'console', level, text: clip(args.map(describe).join(' ')) })
      }),
    ),
    hookMethod(view as Pick<typeof globalThis, 'fetch'>, 'fetch', (original) => async (input, init) => {
      const start = performance.now()
      const url = input instanceof view.Request ? input.url : String(input)
      const method = init?.method ?? (input instanceof view.Request ? input.method : 'GET')
      const request = original.call(view, input, init)
      request.then(
        ({ status }) => sendRequest(method, url, status, start),
        () => sendRequest(method, url, 0, start),
      )
      return request
    }),
    hookMethod(view.XMLHttpRequest.prototype as Pick<XMLHttpRequest, 'open'>, 'open', (original) =>
      function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
        let start = performance.now()
        this.addEventListener('loadstart', () => (start = performance.now()))
        this.addEventListener('loadend', () => sendRequest(method, String(url), this.status, start))
        return (original as (...args: unknown[]) => void).call(this, method, url, ...rest)
      },
    ),
  ]
  return () => unhooks.forEach((unhook) => unhook())
}

function describe(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'message' in value) return String(value.message)
  if (typeof value !== 'object' || value === null) return String(value)
  const seen = new WeakSet<object>()
  return (
    JSON.stringify(value, (_key, item) => {
      if (typeof item === 'bigint') return `${item}n`
      if (typeof item !== 'object' || item === null) return item
      if (seen.has(item)) return '[seen]'
      seen.add(item)
      return item
    }) ?? String(value)
  )
}

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text
}
