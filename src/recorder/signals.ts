import type { ConsoleLevel } from '../shared/types.ts'
import { hookMethod } from './hooks.ts'
import { redactUrl } from './privacy.ts'
import type { Recording } from './record.ts'
import { storage } from './storage.ts'

const CONSOLE_LEVELS: ConsoleLevel[] = ['log', 'info', 'warn', 'error']
const MAX_TEXT = 2000
/** Limits for describing logged objects, which can hold on to half of the page. */
const MAX_DEPTH = 4
const MAX_VALUES = 200
/** Where this tab is in its history. */
const POSITION_KEY = 'replay:position'

/** Records what the page's own code did. Request and response bodies are never recorded. */
export function watchSignals({ view, source, send, listen, serializer }: Recording): () => void {
  const { privacy } = serializer
  // Whatever happens while an event is being sent is not the page's doing.
  let isSending = false
  const sendSafely: typeof send = (event) => {
    if (isSending) return
    isSending = true
    send(event)
    isSending = false
  }

  const describeUrl = (url: string) => redactUrl(url, source.baseURI)
  const sendNavigation = () => {
    const title = source.querySelector('title')
    const isMasked = title !== null && privacy.isInsideMask(title)
    const position = view.navigation?.currentEntry?.index ?? 0
    const back = Number(storage.get(POSITION_KEY) ?? position) - position
    storage.set(POSITION_KEY, String(position))
    sendSafely({
      type: 'navigate',
      url: describeUrl(view.location.href),
      title: privacy.text(source.title, null, isMasked),
      back: back > 0 ? back : undefined,
    })
  }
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

  /** One object can be used for many requests. */
  const requests = new WeakMap<XMLHttpRequest, { method: string; url: string; start: number; isAborted: boolean }>()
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
        // The page has changed its mind, which is not a failure.
        (error) => error?.name !== 'AbortError' && sendRequest(method, url, 0, start),
      )
      return request
    }),
    hookMethod(view.XMLHttpRequest.prototype as Pick<XMLHttpRequest, 'open'>, 'open', (original) =>
      function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
        if (!requests.has(this)) {
          this.addEventListener('loadstart', () => (requests.get(this)!.start = performance.now()))
          this.addEventListener('abort', () => (requests.get(this)!.isAborted = true))
          this.addEventListener('loadend', () => {
            const { method, url, start, isAborted } = requests.get(this)!
            if (!isAborted) sendRequest(method, url, this.status, start)
          })
        }
        requests.set(this, { method, url: String(url), start: performance.now(), isAborted: false })
        return (original as (...args: unknown[]) => void).call(this, method, url, ...rest)
      },
    ),
  ]
  return () => unhooks.forEach((unhook) => unhook())
}

/** Reading a logged object can run the page's code, and must not make its console.log throw. */
function describe(value: unknown): string {
  try {
    if (typeof value === 'string') return value
    if (value && typeof value === 'object' && 'message' in value) return String(value.message)
    if (typeof value !== 'object' || value === null) return String(value)
    const copy = simplify(value, 0, { left: MAX_VALUES })
    return typeof copy === 'string' ? copy : JSON.stringify(copy)
  } catch {
    return '[object]'
  }
}

/** Copies the first few values of an object. Names that start with an underscore are internals of a library. */
function simplify(value: unknown, depth: number, budget: { left: number }): unknown {
  if (typeof value === 'bigint') return `${value}n`
  if (typeof value !== 'object' || value === null) return value
  if ('nodeType' in value && 'nodeName' in value) return `<${String(value.nodeName).toLowerCase()}>`
  if ('toJSON' in value && typeof value.toJSON === 'function') return value.toJSON()
  if (depth === MAX_DEPTH) return '…'

  const copy: Record<string, unknown> = {}
  for (const key in value) {
    if (budget.left-- <= 0) break
    if (Object.hasOwn(value, key) && !key.startsWith('_')) {
      copy[key] = simplify((value as Record<string, unknown>)[key], depth + 1, budget)
    }
  }
  return Array.isArray(value) ? Object.values(copy) : copy
}

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text
}
