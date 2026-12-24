import { frameDocument, isDocument, isElement, isTag, type Root } from '../shared/dom.ts'
import type { EventData, PageSnapshot, RecordedEvent } from '../shared/types.ts'
import { watchInputs } from './inputs.ts'
import { PendingChanges, toDomChanges } from './mutations.ts'
import { watchPointer } from './pointer.ts'
import type { PrivacyOptions } from './privacy.ts'
import { Serializer } from './serialize.ts'
import { watchSignals } from './signals.ts'
import { watchStylesheets } from './stylesheets.ts'

const SCROLL_INTERVAL = 100

export type View = Window & typeof globalThis

export type RecordOptions = PrivacyOptions & {
  /** Records console output, errors, requests and navigation. Off by default. */
  signals?: boolean
}

/** What the individual watchers need from the recording they belong to. */
export type Recording = {
  readonly source: Document
  readonly view: View
  readonly serializer: Serializer
  /** Aborts when recording stops, which also removes every event listener. */
  readonly signal: AbortSignal
  readonly pending: PendingChanges
  send(event: EventData): void
  /** Sends the changes in `pending` once the current script has finished. */
  scheduleFlush(): void
  listen<E extends Event>(target: EventTarget, type: string, handler: (event: E) => void): void
  every(interval: number, run: () => void): void
}

/** Records the document until the returned function is called. */
export function record(
  source: Document,
  emit: (event: RecordedEvent) => void,
  options: RecordOptions = {},
): () => void {
  const view = source.defaultView!
  const serializer = new Serializer(undefined, options)
  const controller = new AbortController()
  const timers: { id: ReturnType<typeof setInterval>; run: () => void }[] = []
  const unhookByDocument = new Map<Document, (() => void)[]>()
  let pending = new PendingChanges()
  let isFlushScheduled = false

  const recording: Recording = {
    source,
    view,
    serializer,
    signal: controller.signal,
    get pending() {
      return pending
    },
    send: (event) => emit({ ...event, timestamp: Date.now() }),
    scheduleFlush() {
      if (isFlushScheduled) return
      isFlushScheduled = true
      queueMicrotask(() => {
        if (!controller.signal.aborted) flush(observer.takeRecords())
      })
    },
    listen(target, type, handler) {
      target.addEventListener(type, handler as EventListener, {
        capture: true,
        passive: true,
        signal: controller.signal,
      })
    },
    every(interval, run) {
      timers.push({ id: setInterval(run, interval), run })
    },
  }

  const observer = new view.MutationObserver(flush)
  const inputs = watchInputs(recording)
  const stylesheets = watchStylesheets(recording)
  const pointer = watchPointer(recording)
  const scrolled = new Set<Node>()
  const frameDocuments = new WeakMap<Element, Document>()

  serializer.onRoot = watchRoot
  recording.send({ type: 'snapshot', ...takeSnapshot() })
  // Sent right after the snapshot, because reading these can take a while.
  stylesheets.repair(source)

  recording.every(SCROLL_INTERVAL, () => {
    scrolled.forEach(sendScroll)
    scrolled.clear()
  })
  const stopSignals = options.signals ? watchSignals(recording) : () => {}

  return () => {
    flush(observer.takeRecords())
    for (const { id, run } of timers) {
      clearInterval(id)
      run()
    }
    controller.abort()
    observer.disconnect()
    stopSignals()
    for (const unhooks of unhookByDocument.values()) unhooks.forEach((unhook) => unhook())
  }

  function flush(records: MutationRecord[]) {
    isFlushScheduled = false
    const current = pending
    pending = new PendingChanges()
    const changes = toDomChanges(records, current, source, serializer, onForget)
    if (Object.keys(changes).length > 0) recording.send({ type: 'mutation', ...changes })
    inputs.afterMutations(records)
  }

  function onForget(node: Node) {
    if (!isDocument(node)) return
    unhookByDocument.get(node)?.forEach((unhook) => unhook())
    unhookByDocument.delete(node)
  }

  function takeSnapshot(): PageSnapshot {
    const scroll: PageSnapshot['scroll'] = {}
    const document = serializer.document(source)
    if (source.scrollingElement && isScrolled(source.scrollingElement)) {
      scroll[document.id] = offsetOf(source.scrollingElement)
    }
    for (const element of source.querySelectorAll('body *')) {
      const id = isScrolled(element) ? serializer.mirror.getId(element) : undefined
      if (id !== undefined) scroll[id] = offsetOf(element)
    }
    return { document, sheets: serializer.takeNewSheets(), width: view.innerWidth, height: view.innerHeight, scroll }
  }

  function watchRoot(root: Root) {
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    // These events stay inside their shadow root, so every root needs its own listeners.
    recording.listen(root, 'scroll', ({ target }) => scrolled.add(target as Node))
    recording.listen(root, 'load', ({ target }) => {
      if (!isElement(target as Node)) return
      if (isTag(target as Element, 'iframe')) onFrameLoad(target as Element)
      if (isTag(target as Element, 'link')) stylesheets.onLoad(target as HTMLLinkElement)
    })
    if (isDocument(root)) watchDocument(root)
  }

  function watchDocument(document: Document) {
    const documentView = document.defaultView
    if (!documentView || unhookByDocument.has(document)) return
    unhookByDocument.set(document, [
      ...inputs.watchDocument(document, documentView),
      ...stylesheets.watchDocument(documentView),
    ])
    pointer.watchDocument(document)
    if (document !== source) return
    let { innerWidth: width, innerHeight: height } = view
    recording.listen(view, 'resize', () => {
      // Chrome also fires this for new frames whose size has not changed.
      if (view.innerWidth === width && view.innerHeight === height) return
      width = view.innerWidth
      height = view.innerHeight
      recording.send({ type: 'resize', width, height })
    })
  }

  function onFrameLoad(frame: Element) {
    const document = frameDocument(frame)
    const previous = frameDocuments.get(frame)
    if (previous && previous !== document) serializer.forget(previous, onForget)
    if (!document || serializer.mirror.getId(document) !== undefined) return
    frameDocuments.set(frame, document)
    pending.hosts.add(frame)
    recording.scheduleFlush()
  }

  function sendScroll(node: Node) {
    const id = serializer.mirror.getId(node)
    const element = isDocument(node) ? node.scrollingElement : (node as Element)
    if (id === undefined || !element) return
    const [x, y] = offsetOf(element)
    recording.send({ type: 'scroll', id, x, y })
  }
}

function isScrolled(element: Element): boolean {
  return element.scrollTop !== 0 || element.scrollLeft !== 0
}

function offsetOf(element: Element): [x: number, y: number] {
  return [Math.round(element.scrollLeft), Math.round(element.scrollTop)]
}
