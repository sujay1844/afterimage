import { Insights } from '../../engine/insights.ts'
import { VirtualPage } from '../../engine/page.ts'
import { type TextMoment, TextTimeline } from '../../engine/text.ts'
import type { Batch, Marker } from '../../shared/protocol.ts'
import type { RecordedEvent, SnapshotEvent } from '../../shared/types.ts'
import { MAX_TIME } from './validate.ts'
import type { NewBlock, SessionStore, SessionUpdate, StoredSession } from '../storage/session-store.ts'

/** A checkpoint is due after this much time or data, whichever comes first. It bounds the work of any seek. */
const CHECKPOINT_INTERVAL = 30_000
const CHECKPOINT_BYTES = 512 * 1024
/** Repeating a large page for the sake of a few small events would cost more than it saves. */
const MIN_CHECKPOINT_SHARE = 0.25
const MAX_BLOCK_BYTES = 256 * 1024
/** How long to wait for a batch that is missing before going on without it. */
const GAP_TIMEOUT = 10_000
const MAX_EARLY_BYTES = 8 * 1024 * 1024
/** Clocks are corrected by small amounts all the time. */
const CLOCK_TOLERANCE = 1000
/** A batch that takes longer, or a page that grows larger, was made to keep the server busy. */
const MAX_BATCH_TIME = 5000
const MAX_NODES = 500_000
const MAX_URL = 4000
const MAX_TITLE = 500
export const ACTIVITY_BUCKET = 1000

export type Watcher = { onEvents(events: RecordedEvent[]): void; onEnd(): void }

/** A session that is still receiving events. Follows its page as it changes, to index it and make checkpoints. */
export class ActiveSession {
  readonly watchers = new Set<Watcher>()
  lastReceived = Date.now()
  /** Whether the visitor closed the page, and has not opened another one yet. */
  hasLeft = false
  private readonly meta: StoredSession
  private readonly store: SessionStore
  private readonly page = new VirtualPage()
  private readonly insights: Insights
  private readonly timeline: TextTimeline

  /** Batches that arrived before the ones they follow. */
  private early = new Map<number, { batch: Batch; bytes: number; since: number }>()
  /** The last batch that storage knows about. */
  private savedSequence: number
  /** Added to the visitor's clock, which may have been set back. */
  private clockShift = 0
  /** Events that are not in a block yet, as JSON. */
  private events: string[] = []
  private eventsFrom = 0
  private eventBytes = 0
  private bytesSinceCheckpoint = 0
  private pageBytes = 0
  private lastCheckpoint = 0
  private nextOrdinal: number
  private blocks: NewBlock[] = []
  private markers: Marker[] = []
  private moments: TextMoment[] = []
  /** Number of user events in each second of the session. */
  private activity = new Map<number, number>()

  constructor(store: SessionStore, meta: StoredSession, nextOrdinal: number) {
    this.store = store
    this.meta = meta
    this.nextOrdinal = nextOrdinal
    this.savedSequence = meta.lastSequence
    this.insights = new Insights((marker) => this.mark(marker))
    this.timeline = new TextTimeline((moment) => this.moments.push(moment))
  }

  /** Continues a session that an earlier run of the server has already stored a part of. */
  static async open(store: SessionStore, sessionId: string, userAgent: string): Promise<ActiveSession> {
    const stored = store.get(sessionId)
    const blocks = store.blocks(sessionId)
    const session = new ActiveSession(store, stored ?? newSession(sessionId, userAgent), blocks.length)
    const checkpoint = blocks.findLastIndex(({ kind }) => kind === 'checkpoint')
    for (const block of blocks.slice(Math.max(checkpoint, 0))) {
      for (const event of await store.readEvents(sessionId, block)) {
        session.timeline.update(event, session.page.apply(event))
        session.lastCheckpoint = event.timestamp
      }
    }
    session.timeline.resume(store.lastMoments(sessionId))
    session.moments = []
    return session
  }

  get id(): string {
    return this.meta.id
  }

  get userAgent(): string {
    return this.meta.userAgent
  }

  get earlyBatches(): Batch[] {
    return Array.from(this.early.values(), ({ batch }) => batch)
  }

  /** Returns false if there is no room for a batch that has to wait. The sender keeps it and tries again. */
  receive(batch: Batch, bytes: number): boolean {
    this.lastReceived = Date.now()
    if (batch.sequence <= this.meta.lastSequence) return true
    const waiting = [...this.early.values()].reduce((total, early) => total + early.bytes, 0)
    const mustWait = batch.sequence !== this.meta.lastSequence + 1 && !this.early.has(batch.sequence)
    if (mustWait && waiting > 0 && waiting + bytes > MAX_EARLY_BYTES) return false
    const { since } = this.early.get(batch.sequence) ?? { since: this.lastReceived }
    this.early.set(batch.sequence, { batch, bytes, since })
    this.processReady()
    return true
  }

  /** Gives up on missing batches once the ones after them have waited long enough. */
  skipGap(now = Date.now()): void {
    while (this.early.size > 0) {
      const next = Math.min(...this.early.keys())
      if (now - this.early.get(next)!.since < GAP_TIMEOUT) return
      this.meta.gapCount += next - this.meta.lastSequence - 1
      this.meta.lastSequence = next - 1
      this.processReady()
    }
  }

  /** Returns everything that has not been saved yet. */
  takeUpdate(): SessionUpdate | null {
    this.cutBlock()
    const moments = [...this.moments, ...this.timeline.takeNew(this.meta.endedAt)]
    // A batch can be empty, but its number still counts.
    const isKnown = this.meta.startedAt === 0 || this.meta.lastSequence === this.savedSequence
    if (isKnown && this.blocks.length === 0 && this.markers.length === 0 && moments.length === 0) return null
    this.savedSequence = this.meta.lastSequence
    const { blocks, markers, activity } = this
    this.blocks = []
    this.markers = []
    this.moments = []
    this.activity = new Map()
    return { session: { ...this.meta }, blocks, markers, moments, activity }
  }

  /** Called when the session is over. */
  finish(): void {
    this.insights.settle(Number.POSITIVE_INFINITY)
    this.timeline.finish(this.meta.endedAt)
    for (const watcher of this.watchers) watcher.onEnd()
  }

  currentSnapshot(): SnapshotEvent | null {
    const snapshot = this.page.snapshot()
    return snapshot && { type: 'snapshot', ...snapshot, timestamp: this.meta.endedAt }
  }

  private processReady(): void {
    for (let batch = this.takeNext(); batch; batch = this.takeNext()) {
      this.meta.lastSequence = batch.sequence
      if (batch.user) this.meta.user = batch.user
      this.hasLeft = batch.isLeaving === true
      const deadline = performance.now() + MAX_BATCH_TIME
      for (const event of batch.events) {
        if (performance.now() > deadline) throw new Error('A batch took too long')
        this.process(event)
      }
      for (const watcher of this.watchers) watcher.onEvents(batch.events)
    }
  }

  private takeNext(): Batch | undefined {
    const sequence = this.meta.lastSequence + 1
    const early = this.early.get(sequence)
    this.early.delete(sequence)
    return early?.batch
  }

  private process(event: RecordedEvent): void {
    // Everything after this point may rely on time never going back.
    const time = Math.round(event.timestamp)
    if (time + this.clockShift < this.meta.endedAt - CLOCK_TOLERANCE) this.clockShift = this.meta.endedAt - time
    event.timestamp = Math.min(Math.max(time + this.clockShift, this.meta.endedAt), MAX_TIME)
    this.meta.startedAt ||= event.timestamp
    this.meta.endedAt = event.timestamp
    this.lastCheckpoint ||= event.timestamp
    this.meta.eventCount++
    if (event.type === 'navigate') {
      const url = event.url.slice(0, MAX_URL)
      if (url !== this.meta.url) this.meta.pageCount++
      this.meta.url = url
      this.meta.title = event.title.slice(0, MAX_TITLE) || this.meta.title
    }

    this.timeline.update(event, this.page.apply(event))
    if (this.page.size > MAX_NODES) throw new Error('The page is too large')
    if (this.insights.update(event, this.page)) {
      const bucket = Math.floor((event.timestamp - this.meta.startedAt) / ACTIVITY_BUCKET)
      this.activity.set(bucket, (this.activity.get(bucket) ?? 0) + 1)
    }
    this.meta.width = Math.round(this.page.width)
    this.meta.height = Math.round(this.page.height)

    const json = JSON.stringify(event)
    if (this.events.length === 0) this.eventsFrom = event.timestamp
    this.events.push(json)
    this.eventBytes += json.length
    this.bytesSinceCheckpoint += json.length
    if (event.type === 'snapshot') this.pageBytes = json.length
    if (this.eventBytes >= MAX_BLOCK_BYTES) this.cutBlock()
    const isDue =
      this.bytesSinceCheckpoint >= CHECKPOINT_BYTES || event.timestamp - this.lastCheckpoint >= CHECKPOINT_INTERVAL
    if (isDue && this.bytesSinceCheckpoint >= this.pageBytes * MIN_CHECKPOINT_SHARE) this.addCheckpoint()
  }

  private addCheckpoint(): void {
    const snapshot = this.currentSnapshot()
    if (!snapshot) return
    this.cutBlock()
    const json = JSON.stringify(snapshot)
    this.addBlock('checkpoint', [json], snapshot.timestamp)
    this.pageBytes = json.length
    this.bytesSinceCheckpoint = 0
    this.lastCheckpoint = this.meta.endedAt
  }

  private cutBlock(): void {
    if (this.events.length === 0) return
    this.addBlock('events', this.events, this.eventsFrom)
    this.events = []
    this.eventBytes = 0
  }

  private addBlock(kind: NewBlock['kind'], events: string[], from: number): void {
    const ordinal = this.nextOrdinal++
    const data = this.store.encodeBlock(this.id, ordinal, `[${events.join(',')}]`)
    if (data) this.blocks.push({ ordinal, kind, from, to: this.meta.endedAt, data })
  }

  private mark(marker: Marker): void {
    this.markers.push({ ...marker, label: marker.label.slice(0, 300) })
  }
}

function newSession(id: string, userAgent: string): StoredSession {
  return {
    id,
    user: null,
    startedAt: 0,
    endedAt: 0,
    url: '',
    title: '',
    pageCount: 0,
    userAgent,
    width: 0,
    height: 0,
    eventCount: 0,
    gapCount: 0,
    lastSequence: 0,
  }
}
