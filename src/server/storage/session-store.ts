import { randomUUID } from 'node:crypto'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import type { TextMoment } from '../../engine/text.ts'
import type { BlockInfo, Marker, SearchHit, SessionSummary } from '../../shared/protocol.ts'
import type { RecordedEvent } from '../../shared/types.ts'
import type { Database } from './database.ts'
import type { ObjectStore } from './object-store.ts'
import { createKey, decrypt, encrypt } from './vault.ts'

export type NewBlock = {
  ordinal: number
  kind: BlockInfo['kind']
  from: number
  to: number
  /** Compressed and encrypted. */
  data: Buffer
}

export type StoredSession = Omit<SessionSummary, 'storedBytes' | 'isLive'> & { lastSequence: number }

/** Everything a session gained since it was last saved. */
export type SessionUpdate = { session: StoredSession; blocks: NewBlock[]; markers: Marker[]; moments: TextMoment[]; activity: Map<number, number> }

type BlockRow = BlockInfo & { object: string; offset: number }

const SESSION_COLUMNS = `
  id, user, started_at AS startedAt, ended_at AS endedAt, active_ms AS activeMs, url, title, page_count AS pageCount, user_agent AS userAgent,
  width, height, event_count AS eventCount, click_count AS clickCount, error_count AS errorCount,
  rage_count AS rageCount, dead_count AS deadCount, gap_count AS gapCount, last_sequence AS lastSequence`
const STORED_BYTES = '(SELECT coalesce(sum(length), 0) FROM blocks WHERE session_id = sessions.id) AS storedBytes'
const BLOCK_COLUMNS = 'ordinal, kind, object, offset, length, from_time AS "from", to_time AS "to"'

export const FILTERS = {
  all: 'TRUE',
  errors: 'error_count > 0',
  frustrated: 'rage_count + dead_count > 0',
}

export type ListOptions = { filter: keyof typeof FILTERS; before: number; limit: number }

export class SessionStore {
  private readonly database: Database
  private readonly objects: ObjectStore
  private readonly masterKey: Buffer
  private readonly keys = new Map<string, Buffer>()

  constructor(database: Database, objects: ObjectStore, masterKey: Buffer) {
    this.database = database
    this.objects = objects
    this.masterKey = masterKey
  }

  /** Returns the session's own key, creating it for a new session. Null if the session has been deleted. */
  keyFor(sessionId: string): Buffer | null {
    const cached = this.keys.get(sessionId)
    if (cached) return cached
    if (this.isDeleted(sessionId)) return null

    const row = this.database.get<{ wrapped: Uint8Array }>('SELECT wrapped FROM keys WHERE session_id = :id', {
      id: sessionId,
    })
    const key = row ? decrypt(Buffer.from(row.wrapped), this.masterKey, sessionId) : createKey()
    if (!row) {
      const wrapped = encrypt(key, this.masterKey, sessionId)
      this.database.run('INSERT INTO keys (session_id, wrapped) VALUES (:id, :wrapped)', { id: sessionId, wrapped })
    }
    this.keys.set(sessionId, key)
    return key
  }

  isDeleted(sessionId: string): boolean {
    return this.database.get('SELECT id FROM deleted_sessions WHERE id = :id', { id: sessionId }) !== undefined
  }

  encodeBlock(sessionId: string, ordinal: number, events: RecordedEvent[]): Buffer | null {
    const key = this.keyFor(sessionId)
    return key && encrypt(zstdCompressSync(JSON.stringify(events)), key, `${sessionId}/${ordinal}`)
  }

  /** Writes the blocks of many sessions as one object, then records where each of them is. */
  async save(updates: SessionUpdate[]): Promise<void> {
    const blocks = updates.flatMap(({ session, blocks }) => blocks.map((block) => ({ ...block, sessionId: session.id })))
    const object = `${Date.now()}-${randomUUID()}`
    if (blocks.length > 0) await this.objects.put(object, Buffer.concat(blocks.map(({ data }) => data)))

    this.database.transaction(() => {
      // A session may have been deleted while the object was being written.
      for (const update of updates) if (!this.isDeleted(update.session.id)) this.saveUpdate(update)
      let offset = 0
      for (const { sessionId, ordinal, kind, from, to, data } of blocks) {
        if (!this.isDeleted(sessionId)) {
          this.database.run(
            `INSERT INTO blocks VALUES (:sessionId, :ordinal, :kind, :object, :offset, :length, :from, :to)`,
            { sessionId, ordinal, kind, object, offset, length: data.length, from, to },
          )
        }
        offset += data.length
      }
    })
  }

  get(sessionId: string): StoredSession | undefined {
    return this.database.get(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = :id`, { id: sessionId })
  }

  summary(sessionId: string): Omit<SessionSummary, 'isLive'> | undefined {
    return this.database.get(`SELECT ${SESSION_COLUMNS}, ${STORED_BYTES} FROM sessions WHERE id = :id`, { id: sessionId })
  }

  list({ filter, before, limit }: ListOptions): Omit<SessionSummary, 'isLive'>[] {
    return this.database.all(
      `SELECT ${SESSION_COLUMNS}, ${STORED_BYTES} FROM sessions
       WHERE started_at < :before AND ${FILTERS[filter]} ORDER BY started_at DESC LIMIT :limit`,
      { before, limit },
    )
  }

  /** Counts user events in equal slices of the session. */
  activity(sessionId: string): { bucket: number; count: number }[] {
    return this.database.all('SELECT bucket, count FROM activity WHERE session_id = :id ORDER BY bucket', { id: sessionId })
  }

  /** The latest text seen in each node. */
  lastMoments(sessionId: string): TextMoment[] {
    return this.database.all(
      `SELECT node_id AS nodeId, text, max(from_time) AS "from", to_time AS "to"
       FROM moments WHERE session_id = :id GROUP BY node_id`,
      { id: sessionId },
    )
  }

  markers(sessionId: string): Marker[] {
    return this.database.all('SELECT at, kind, label FROM markers WHERE session_id = :id ORDER BY at', { id: sessionId })
  }

  blocks(sessionId: string): BlockRow[] {
    return this.database.all(`SELECT ${BLOCK_COLUMNS} FROM blocks WHERE session_id = :id ORDER BY ordinal`, {
      id: sessionId,
    })
  }

  block(sessionId: string, ordinal: number): BlockRow | undefined {
    return this.database.get(`SELECT ${BLOCK_COLUMNS} FROM blocks WHERE session_id = :id AND ordinal = :ordinal`, {
      id: sessionId,
      ordinal,
    })
  }

  /** Returns the block's zstd-compressed JSON. Null if the session has been deleted. */
  async readCompressed(sessionId: string, { ordinal, object, offset, length }: BlockRow): Promise<Buffer | null> {
    const key = this.keyFor(sessionId)
    if (!key) return null
    return decrypt(await this.objects.getRange(object, offset, length), key, `${sessionId}/${ordinal}`)
  }

  async readEvents(sessionId: string, block: BlockRow): Promise<RecordedEvent[]> {
    const data = await this.readCompressed(sessionId, block)
    return data ? JSON.parse(zstdDecompressSync(data).toString()) : []
  }

  search(query: string, limit: number): SearchHit[] {
    const words = query.match(/[\p{L}\p{N}]+/gu)
    if (!words) return []
    // The words have to appear together and in order. The last one may still be incomplete.
    const phrase = `"${words.join(' ')}" *`
    return this.database.all(
      `SELECT session_id AS sessionId, node_id AS nodeId, moments.text, from_time AS "from", to_time AS "to"
       FROM moments_text JOIN moments ON moments.id = moments_text.rowid
       WHERE moments_text MATCH :phrase ORDER BY from_time DESC LIMIT :limit`,
      { phrase, limit },
    )
  }

  /** Throws away the key first. From then on the stored blocks are noise, wherever copies of them may be. */
  async delete(sessionId: string): Promise<void> {
    const objects = new Set(this.blocks(sessionId).map(({ object }) => object))
    this.keys.delete(sessionId)
    this.database.transaction(() => {
      this.database.run('INSERT OR IGNORE INTO deleted_sessions VALUES (:id)', { id: sessionId })
      this.database.run('DELETE FROM keys WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM moments WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM markers WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM activity WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM blocks WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM sessions WHERE id = :id', { id: sessionId })
    })
    this.database.checkpoint()
    for (const object of objects) if (!this.isUsed(object)) await this.objects.delete(object)
  }

  /** Removes objects that a crash left behind before their blocks were recorded. */
  async deleteOrphans(): Promise<void> {
    for (const object of await this.objects.list()) if (!this.isUsed(object)) await this.objects.delete(object)
  }

  private isUsed(object: string): boolean {
    return this.database.get('SELECT 1 FROM blocks WHERE object = :object LIMIT 1', { object }) !== undefined
  }

  private saveUpdate({ session, markers, moments, activity }: SessionUpdate): void {
    this.database.run(
      `INSERT OR REPLACE INTO sessions VALUES (:id, :user, :startedAt, :endedAt, :activeMs, :url, :title, :pageCount, :userAgent,
        :width, :height, :eventCount, :clickCount, :errorCount, :rageCount, :deadCount, :gapCount, :lastSequence)`,
      session,
    )
    const { id: sessionId } = session
    for (const { at, kind, label } of markers) {
      this.database.run('INSERT INTO markers VALUES (:sessionId, :at, :kind, :label)', { sessionId, at, kind, label })
    }
    for (const { nodeId, text, from, to } of moments) {
      this.database.run(
        `INSERT INTO moments (session_id, node_id, text, from_time, to_time)
         VALUES (:sessionId, :nodeId, :text, :from, :to)
         ON CONFLICT DO UPDATE SET to_time = excluded.to_time`,
        { sessionId, nodeId, text, from, to },
      )
    }
    for (const [bucket, count] of activity) {
      this.database.run(
        `INSERT INTO activity VALUES (:sessionId, :bucket, :count)
         ON CONFLICT DO UPDATE SET count = count + excluded.count`,
        { sessionId, bucket, count },
      )
    }
  }
}
