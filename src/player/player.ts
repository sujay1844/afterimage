import { VirtualPage } from '../engine/page.ts'
import type { BlockInfo, Period } from '../shared/protocol.ts'
import type { RecordedEvent, SnapshotEvent } from '../shared/types.ts'
import { PointerTrack } from './pointer-track.ts'
import { Stage } from './stage.ts'

/** Blocks that start within this much playing time are loaded in advance. */
const LOOKAHEAD = 10_000
/** Idle stretches are played in about this long. */
const IDLE_DURATION = 800
const MAX_FRAME = 250
/** How far behind a live session is shown, so that uneven delivery does not show. */
const LIVE_DELAY = 700
const MAX_CACHED_BLOCKS = 40
/** How long to wait after a failed download, as long as there is something left to play. */
const RETRY_DELAY = 1000

export type Recording = {
  from: number
  to: number
  blocks: BlockInfo[]
  idle: Period[]
  load(ordinal: number): Promise<RecordedEvent[]>
}

export type PlayerState = {
  status: 'loading' | 'paused' | 'playing' | 'ended'
  /** Whether it plays, or will as soon as it can. */
  wantsPlay: boolean
  speed: number
  skipsIdle: boolean
  isSkipping: boolean
  /** Why the recording cannot be played any further. */
  error: string | null
}

/**
 * Plays a recording.
 *
 * Seeking starts from the last checkpoint before the target. The events in between are applied to a page that exists
 * only as data, and the browser gets to see nothing but the result.
 */
export class Player {
  readonly stage: Stage
  private readonly recording: Recording
  private readonly pointer = new PointerTrack()
  private readonly listeners = new Set<() => void>()
  private readonly cache = new Map<number, Promise<RecordedEvent[]>>()
  private current: PlayerState = {
    status: 'loading',
    wantsPlay: false,
    speed: 1,
    skipsIdle: true,
    isSkipping: false,
    error: null,
  }
  private position: number
  /** Loaded events that are still ahead. */
  private queue: RecordedEvent[] = []
  /** Index of the first block that has not been queued. */
  private nextBlock = 0
  private isFilling = false
  private nextFill = 0
  private lastSeek = 0
  private isSeeking = false
  private frame = 0
  private lastFrame = 0
  private isLive = false
  private isDestroyed = false

  constructor(container: HTMLElement, recording: Recording) {
    this.stage = new Stage(container)
    this.recording = recording
    this.position = recording.from
  }

  get state(): PlayerState {
    return this.current
  }

  get time(): number {
    return this.position
  }

  /** Calls the listener when the state changes. The time changes all the time, so it has to be asked for. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  play(): void {
    const { from, to } = this.recording
    if (this.current.status === 'ended' && !this.isSeeking) return void (to > from && this.playFrom(from))
    this.update({ wantsPlay: true })
    if (!this.isSeeking) this.start()
  }

  playFrom(time: number): void {
    this.update({ wantsPlay: true })
    void this.seek(time)
  }

  pause(): void {
    cancelAnimationFrame(this.frame)
    this.update({ wantsPlay: false, isSkipping: false })
    if (this.current.status === 'playing') this.update({ status: 'paused' })
  }

  setSpeed(speed: number): void {
    this.update({ speed })
  }

  setSkipsIdle(skipsIdle: boolean): void {
    this.update({ skipsIdle })
  }

  /**
   * Shows the page as it was at a given time. If another seek starts before this one is done, that one wins.
   * Resolves to whether the page is there now.
   */
  async seek(time: number): Promise<boolean> {
    const seek = ++this.lastSeek
    this.isSeeking = true
    cancelAnimationFrame(this.frame)

    const { blocks, from, to } = this.recording
    const target = Math.min(Math.max(time, from), to)
    const start = this.startFor(target)
    const canContinue = this.stage.page !== null && target >= this.position && start === this.startFor(this.position)
    const first = canContinue ? this.nextBlock : start
    const end = blocks.findLastIndex((block) => block.from <= target) + 1
    const needed = blocks.slice(first, end).filter((block, index) => block.kind === 'events' || first + index === start)
    const slow = setTimeout(() => seek === this.lastSeek && this.update({ status: 'loading' }), 100)
    const events = await Promise.all(needed.map(({ ordinal }) => this.load(ordinal))).then(
      (blocks) => blocks.flat(),
      (error: Error) => error,
    )
    clearTimeout(slow)
    if (seek !== this.lastSeek || this.isDestroyed) return false
    this.isSeeking = false
    if (events instanceof Error) {
      this.fail(events)
      return false
    }

    if (!canContinue) this.pointer.clear()
    this.pointer.add(events)
    this.queue = canContinue ? [...this.queue, ...events] : events
    this.nextBlock = Math.max(first, end)
    this.position = target
    this.nextFill = 0
    try {
      if (canContinue) this.applyQueue()
      else this.rebuild()
    } catch (error) {
      this.fail(error as Error)
      return false
    }
    this.stage.movePointer(this.pointer.at(target))
    void this.fill()

    if (target >= to) this.update({ status: 'ended', wantsPlay: false, isSkipping: false, error: null })
    else if (this.current.wantsPlay) this.start()
    else this.update({ status: 'paused', isSkipping: false, error: null })
    return true
  }

  /** The page as it was at some other time, without going there. */
  async snapshotAt(time: number): Promise<SnapshotEvent | null> {
    const { blocks } = this.recording
    const start = this.startFor(time)
    const needed = blocks.slice(start).filter(({ kind, from }, index) => from <= time && (kind === 'events' || index === 0))
    const events = await Promise.all(needed.map(({ ordinal }) => this.load(ordinal)))
    return pageAt(events.flat(), time).snapshot
  }

  /** Continues with events as they happen. */
  follow(events: RecordedEvent[]): void {
    if (events.length === 0) return
    this.pointer.add(events)
    this.queue.push(...events)
    this.recording.to = events.at(-1)!.timestamp
    if (this.isLive) return
    this.isLive = true
    this.position = this.recording.to
    this.applyQueue()
    this.position -= LIVE_DELAY
    this.play()
  }

  destroy(): void {
    this.isDestroyed = true
    cancelAnimationFrame(this.frame)
    this.stage.destroy()
    this.listeners.clear()
  }

  private start(): void {
    if (this.isDestroyed) return
    this.update({ status: 'playing', error: null })
    this.lastFrame = performance.now()
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number): void => {
    // The first frame may have begun before we asked for it.
    const elapsed = Math.min(Math.max(now - this.lastFrame, 0), MAX_FRAME)
    this.lastFrame = now
    const idle = this.current.skipsIdle && !this.isLive ? this.idleAt(this.position) : undefined
    const speed = idle ? Math.max(this.current.speed, (idle.to - idle.from) / IDLE_DURATION) : this.current.speed
    if (this.current.isSkipping !== Boolean(idle)) this.update({ isSkipping: Boolean(idle) })

    const limit = Math.min(this.loadedUntil, idle?.to ?? Number.POSITIVE_INFINITY)
    this.position = Math.min(this.position + elapsed * speed, limit)
    // After falling behind a live session, catch up at once instead of staying behind.
    const isBehind = this.isLive && this.recording.to - this.position > 3 * LIVE_DELAY
    if (isBehind) this.position = this.recording.to - LIVE_DELAY
    this.applyQueue()
    this.stage.movePointer(this.pointer.at(this.position))
    void this.fill()

    if (!this.isLive && this.position >= this.recording.to) {
      return this.update({ status: 'ended', wantsPlay: false, isSkipping: false })
    }
    this.frame = requestAnimationFrame(this.tick)
  }

  /** Everything up to here can be played without waiting. */
  private get loadedUntil(): number {
    if (this.isLive) return Number.POSITIVE_INFINITY
    return this.recording.blocks[this.nextBlock]?.from ?? this.recording.to
  }

  private idleAt(time: number): Period | undefined {
    return this.recording.idle.find(({ from, to }) => from <= time && time < to)
  }

  /** Index of the block to start from: the last checkpoint before this time, or else the first block. */
  private startFor(time: number): number {
    return Math.max(0, this.recording.blocks.findLastIndex(({ kind, to }) => kind === 'checkpoint' && to <= time))
  }

  private applyQueue(): void {
    const count = this.queue.findIndex(({ timestamp }) => timestamp > this.position)
    const due = this.queue.splice(0, count === -1 ? this.queue.length : count)
    for (const event of due) {
      try {
        this.stage.apply(event)
      } catch (error) {
        // One event that makes no sense is no reason to stop showing the others.
        console.warn('Could not replay', event, error)
      }
    }
  }

  /** Applies what is due without rendering any of it, and then shows the result. */
  private rebuild(): void {
    const { snapshot, count } = pageAt(this.queue, this.position)
    this.queue.splice(0, count)
    if (snapshot) this.stage.show(snapshot)
  }

  /** Loads the next blocks before they are needed. */
  private async fill(): Promise<void> {
    if (this.isFilling || performance.now() < this.nextFill) return
    this.isFilling = true
    const seek = this.lastSeek
    await this.loadAhead(seek).catch((error: Error) => {
      if (seek !== this.lastSeek) return
      if (this.position >= this.loadedUntil) return this.fail(error)
      this.nextFill = performance.now() + RETRY_DELAY
    })
    this.isFilling = false
  }

  private async loadAhead(seek: number): Promise<void> {
    const { blocks } = this.recording
    while (seek === this.lastSeek && !this.isDestroyed) {
      const block = blocks[this.nextBlock]
      if (!block || block.from > this.position + LOOKAHEAD * this.current.speed) break
      const events = block.kind === 'events' ? await this.load(block.ordinal) : []
      if (seek !== this.lastSeek) break
      this.queue.push(...events)
      this.pointer.add(events)
      this.nextBlock++
    }
  }

  private fail({ message }: Error): void {
    cancelAnimationFrame(this.frame)
    this.update({ status: 'paused', wantsPlay: false, isSkipping: false, error: message })
  }

  private load(ordinal: number): Promise<RecordedEvent[]> {
    const cached = this.cache.get(ordinal)
    if (cached) return cached
    const loading = this.recording.load(ordinal)
    this.cache.set(ordinal, loading)
    if (this.cache.size > MAX_CACHED_BLOCKS) this.cache.delete(this.cache.keys().next().value!)
    // A failed download can be tried again.
    loading.catch(() => this.cache.delete(ordinal))
    return loading
  }

  private update(change: Partial<PlayerState>): void {
    this.current = { ...this.current, ...change }
    for (const listener of this.listeners) listener()
  }
}

/** Applies the events up to a given time, and says how many those were. */
function pageAt(events: RecordedEvent[], time: number): { snapshot: SnapshotEvent | null; count: number } {
  const page = new VirtualPage()
  let count = 0
  for (const event of events) {
    // A recording starts a little before its first snapshot. Rather show that one early than nothing at all.
    if (event.timestamp > time && page.document) break
    page.apply(event)
    count++
  }
  const snapshot = page.snapshot()
  return { snapshot: snapshot && { type: 'snapshot', ...snapshot, timestamp: time }, count }
}
