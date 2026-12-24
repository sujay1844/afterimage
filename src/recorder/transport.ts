import type { Batch, IngestReply } from '../shared/protocol.ts'
import type { RecordedEvent } from '../shared/types.ts'
import { storage } from './storage.ts'

const SEND_INTERVAL = 2000
const WATCHED_INTERVAL = 150
const MAX_BATCH_BYTES = 512 * 1024
/** Browsers refuse larger requests from a page that is closing. */
const MAX_FINAL_BYTES = 60 * 1024
/** Recording stops rather than use more of the page's memory than this. */
const MAX_WAITING_BYTES = 20 * 1024 * 1024
const MAX_RETRY_DELAY = 30_000
const STORAGE_KEY = 'replay:unsent'

/** Taken before the recorder starts listening to fetch, so that our own requests are not recorded. */
const sendRequest = globalThis.fetch.bind(globalThis)

type Packed = { sequence: number; body: string }

export type TransportOptions = {
  endpoint: string
  sessionId: string
  /** The number of the last batch this session has used, on this page or an earlier one. */
  lastSequence: number
  onSequence(sequence: number): void
  /** The server does not want this session any more, or cannot keep up. */
  onStop(): void
}

/**
 * Gets events to the server, in order, exactly once.
 *
 * Batches are sent one at a time and repeated until they are acknowledged. The server ignores repeats, so when in doubt
 * we send again. What is left when the page closes is kept for the next page of the same site.
 */
export class Transport {
  private readonly options: TransportOptions
  private events: string[] = []
  private eventBytes = 0
  private queue: Packed[]
  private queueBytes = 0
  private sequence: number
  private interval = SEND_INTERVAL
  private timer: ReturnType<typeof setTimeout> | null = null
  private isSending = false
  private failures = 0
  private isStopped = false
  /** Nothing new is accepted, but what is waiting is still sent. */
  private isClosed = false
  private user: string | undefined

  constructor(options: TransportOptions) {
    this.options = options
    this.sequence = options.lastSequence
    this.queue = takeUnsent(options.sessionId)
    if (this.queue.length > 0) this.schedule(0)
  }

  identify(user: string): void {
    this.user = user
  }

  add(event: RecordedEvent): void {
    if (this.isStopped || this.isClosed) return
    const json = JSON.stringify(event)
    this.events.push(json)
    this.eventBytes += json.length
    if (this.eventBytes + this.queueBytes > MAX_WAITING_BYTES) return this.stop()
    // Without its snapshot a recording is worth nothing, and a large one cannot be sent while the page closes.
    const isUrgent = event.type === 'snapshot' || this.eventBytes >= MAX_BATCH_BYTES
    this.schedule(isUrgent ? 0 : this.interval)
  }

  /** Called when the page may be gone in a moment, so there is no time to wait for anything. */
  sendFinal({ isLeaving }: { isLeaving?: true } = {}): void {
    if (this.isStopped) return
    if (this.isClosed) return
    this.pack(isLeaving)
    this.isClosed = isLeaving === true
    let room = MAX_FINAL_BYTES
    for (const { body } of this.queue) {
      if (body.length <= room) room -= new Blob([body]).size
      else break
      if (room < 0) break
      void sendRequest(this.options.endpoint, { method: 'POST', body, keepalive: true }).catch(() => {})
    }
    const unsent = JSON.stringify({ sessionId: this.options.sessionId, queue: this.queue })
    storage.set(STORAGE_KEY, this.queue.length > 0 ? unsent : null)
  }

  private schedule(delay: number): void {
    if (this.timer !== null && delay > 0) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.sendAll()
    }, delay)
  }

  private pack(isLeaving?: true): void {
    if (this.events.length === 0 && !isLeaving) return
    this.sequence++
    this.options.onSequence(this.sequence)
    const { sessionId } = this.options
    const envelope = { sessionId, sequence: this.sequence, user: this.user, isLeaving } satisfies Omit<Batch, 'events'>
    const body = `${JSON.stringify(envelope).slice(0, -1)},"events":[${this.events.join(',')}]}`
    this.queue.push({ sequence: this.sequence, body })
    this.queueBytes += body.length
    this.events = []
    this.eventBytes = 0
  }

  private async sendAll(): Promise<void> {
    if (this.isSending || this.isStopped) return
    this.isSending = true
    this.pack()
    while (this.queue.length > 0 && !this.isStopped) {
      const batch = this.queue[0]!
      const response = await this.send(batch.body)
      if (this.isStopped) break
      if (response && (response.status === 410 || response.status === 401)) return this.stop()
      if (!response || response.status >= 500 || response.status === 429) {
        this.failures++
        break
      }

      // Anything else will not get better by trying again.
      this.failures = 0
      this.queue = this.queue.filter((waiting) => waiting !== batch)
      this.queueBytes -= batch.body.length
      if (response.ok) {
        // Something between us and the server may have answered in its place.
        const reply: IngestReply | null = await response.json().catch(() => null)
        this.interval = reply?.isWatched ? WATCHED_INTERVAL : SEND_INTERVAL
      }
    }
    this.isSending = false
    if (this.queue.length > 0) this.schedule(Math.min(1000 * 2 ** this.failures, MAX_RETRY_DELAY))
    else if (this.events.length > 0) this.schedule(this.interval)
  }

  private async send(body: string): Promise<Response | null> {
    const compressed = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
    return sendRequest(this.options.endpoint, {
      method: 'POST',
      body: compressed,
      headers: { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' },
    }).catch(() => null)
  }

  private stop(): void {
    this.isStopped = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.events = []
    this.queue = []
    this.options.onStop()
  }
}

function takeUnsent(sessionId: string): Packed[] {
  const stored = storage.get(STORAGE_KEY)
  storage.set(STORAGE_KEY, null)
  if (!stored) return []
  const unsent = JSON.parse(stored) as { sessionId: string; queue: Packed[] }
  return unsent.sessionId === sessionId ? unsent.queue : []
}
