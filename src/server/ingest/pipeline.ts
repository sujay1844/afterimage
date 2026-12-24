import { setImmediate } from 'node:timers/promises'
import type { Batch } from '../../shared/protocol.ts'
import type { SessionStore, SessionUpdate } from '../storage/session-store.ts'
import { decrypt, encrypt } from '../storage/vault.ts'
import type { Journal } from './journal.ts'
import { ActiveSession } from './session.ts'

/** A session is over when nothing has arrived for this long. */
const SESSION_TIMEOUT = 60_000
const ID_LENGTH_BYTES = 1
/** Sessions stored in one go. In between, the server can answer requests. */
const SAVE_CHUNK = 25
const SQLITE_CONSTRAINT = 19

export type Received = { status: 'accepted'; session: ActiveSession } | { status: 'refused' }

/**
 * Takes batches in, and gets them into storage.
 *
 * A batch is journaled, acknowledged, and applied to its session in memory. Every few seconds, all sessions are saved
 * together and the journal files they came from are deleted. After a crash, the journal is simply processed again:
 * sessions remember the last batch they stored, so nothing is counted twice.
 */
export class Pipeline {
  private readonly store: SessionStore
  private readonly journal: Journal
  private readonly sessions = new Map<string, Promise<ActiveSession>>()
  private readonly inFlight = new Set<Promise<unknown>>()
  private saving: Promise<void> = Promise.resolve()
  /** Kept until they are stored, so that a full disk delays data but never drops it. */
  private unsaved: SessionUpdate[] = []
  /** Sessions whose recordings make no sense. They must not get in the way of the others. */
  private readonly broken = new Set<string>()

  constructor(store: SessionStore, journal: Journal) {
    this.store = store
    this.journal = journal
  }

  /** Processes what a crash left in the journal. */
  async recover(): Promise<number> {
    await this.store.deleteOrphans()
    const records = await this.journal.open()
    for (const record of records) {
      const batch = this.decode(record)
      if (batch) await this.process(batch, batch.userAgent)
    }
    await this.save()
    return records.length
  }

  receive(batch: Batch, userAgent: string): Promise<Received> {
    const work = this.accept(batch, userAgent)
    this.inFlight.add(work)
    return work.finally(() => this.inFlight.delete(work))
  }

  async isLive(sessionId: string): Promise<boolean> {
    const session = await this.sessions.get(sessionId)
    return session !== undefined && !session.hasLeft
  }

  active(sessionId: string): Promise<ActiveSession> | undefined {
    return this.sessions.get(sessionId)
  }

  isActive(sessionId: string): boolean {
    return this.sessions.has(sessionId)
  }

  /** Stores everything received so far. Only one save runs at a time. */
  save(now = Date.now()): Promise<void> {
    this.saving = this.saving.catch(() => {}).then(() => this.saveAll(now))
    return this.saving
  }

  async delete(sessionId: string): Promise<void> {
    const session = await this.sessions.get(sessionId)
    this.sessions.delete(sessionId)
    for (const watcher of session?.watchers ?? []) watcher.onEnd()
    await this.saving.catch(() => {})
    await this.store.delete(sessionId)
  }

  async close(): Promise<void> {
    await Promise.allSettled(this.inFlight)
    await this.save()
    await this.journal.close()
  }

  private async accept(batch: Batch, userAgent: string): Promise<Received> {
    const record = this.encode(batch, userAgent)
    if (!record || this.broken.has(batch.sessionId)) return { status: 'refused' }
    await this.journal.append(record)
    const session = await this.process(batch, userAgent)
    return session ? { status: 'accepted', session } : { status: 'refused' }
  }

  private async process(batch: Batch, userAgent: string): Promise<ActiveSession | null> {
    if (this.broken.has(batch.sessionId)) return null
    const existing = this.sessions.get(batch.sessionId)
    const opening = existing ?? ActiveSession.open(this.store, batch.sessionId, userAgent)
    if (!existing) this.sessions.set(batch.sessionId, opening)
    return this.guard(batch.sessionId, async () => {
      const session = await opening
      session.receive(batch)
      return session
    })
  }

  /** Gives up on a session that cannot be processed. */
  private async guard<Result>(sessionId: string, work: () => Result | Promise<Result>): Promise<Result | null> {
    try {
      return await work()
    } catch (error) {
      console.error(`Session ${sessionId} is broken:`, error)
      this.broken.add(sessionId)
      this.sessions.delete(sessionId)
      return null
    }
  }

  private async saveAll(now: number): Promise<void> {
    const current = await this.journal.rotate()
    // Everything in the older files is applied to its session once these are done.
    await Promise.allSettled(this.inFlight)

    const sessions = await Promise.all(this.sessions.values())
    const over = sessions.filter(({ lastReceived }) => now - lastReceived >= SESSION_TIMEOUT)
    for (const session of sessions) {
      const update = await this.guard(session.id, () => {
        session.skipGap(now)
        if (over.includes(session)) session.finish()
        return session.takeUpdate()
      })
      if (update) this.unsaved.push(update)
    }
    while (this.unsaved.length > 0) {
      await this.saveChunk(this.unsaved.slice(0, SAVE_CHUNK))
      this.unsaved.splice(0, SAVE_CHUNK)
      await setImmediate()
    }
    // Only now can a session be opened again from storage. If it received more in the meantime, it is not over.
    for (const session of over) if (now - session.lastReceived >= SESSION_TIMEOUT) this.sessions.delete(session.id)
    // Early batches exist only in memory and in the journal, so the journal has to stay.
    if (!sessions.some((session) => session.hasEarlyBatches)) await this.journal.deleteBefore(current)
  }

  private async saveChunk(updates: SessionUpdate[]): Promise<void> {
    try {
      await this.store.save(updates)
    } catch (error) {
      if (!isConstraintError(error)) throw error
      if (updates.length === 1) return void (await this.guard(updates[0]!.session.id, () => Promise.reject(error)))
      for (const update of updates) await this.saveChunk([update])
    }
  }

  /** The journal is encrypted too, so deleting a session also covers what has not been saved yet. */
  private encode(batch: Batch, userAgent: string): Buffer | null {
    const key = this.store.keyFor(batch.sessionId)
    if (!key) return null
    const id = Buffer.from(batch.sessionId)
    const content = encrypt(Buffer.from(JSON.stringify({ ...batch, userAgent })), key, batch.sessionId)
    return Buffer.concat([Buffer.from([id.length]), id, content])
  }

  private decode(record: Buffer): (Batch & { userAgent: string }) | null {
    const start = ID_LENGTH_BYTES + record[0]!
    const sessionId = record.subarray(ID_LENGTH_BYTES, start).toString()
    const key = this.store.keyFor(sessionId)
    return key && JSON.parse(decrypt(record.subarray(start), key, sessionId).toString())
  }
}

/** The data itself was refused, as opposed to a full disk or anything else that may pass. */
function isConstraintError(error: unknown): boolean {
  return error instanceof Error && 'errcode' in error && (Number(error.errcode) & 0xff) === SQLITE_CONSTRAINT
}
