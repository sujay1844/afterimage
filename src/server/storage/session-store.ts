import { randomUUID } from 'node:crypto'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import type { TextMoment } from '../../engine/text.ts'
import type { BlockInfo, Marker, SearchHit, SessionSummary } from '../../shared/protocol.ts'
import type { RecordedEvent } from '../../shared/types.ts'
import type { Occurrence } from '../problems.ts'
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

export type StoredSession = Omit<SessionSummary, 'storedBytes' | 'problem' | 'isLive'> & { lastSequence: number }

/** Everything a session gained since it was last saved. */
export type SessionUpdate = { session: StoredSession; blocks: NewBlock[]; markers: Marker[]; moments: TextMoment[]; activity: Map<number, number> }

type BlockRow = BlockInfo & { object: string; offset: number }
type SummaryRow = Omit<SessionSummary, 'problem' | 'isLive'> & { problem: string | null }

const SESSION_FIELDS: Record<Exclude<keyof StoredSession, 'id'>, string> = {
  user: 'user',
  startedAt: 'started_at',
  endedAt: 'ended_at',
  url: 'url',
  title: 'title',
  pageCount: 'page_count',
  userAgent: 'user_agent',
  width: 'width',
  height: 'height',
  eventCount: 'event_count',
  gapCount: 'gap_count',
  lastSequence: 'last_sequence',
}
const FIELDS = Object.entries(SESSION_FIELDS)
const SESSION_COLUMNS = ['id', ...FIELDS.map(([name, column]) => `${column} AS ${name}`)].join(', ')
const SAVE_SESSION = `
  INSERT INTO sessions (id, ${FIELDS.map(([, column]) => column).join(', ')})
  VALUES (:id, ${FIELDS.map(([name]) => `:${name}`).join(', ')})
  ON CONFLICT (id) DO UPDATE SET ${FIELDS.map(([, column]) => `${column} = excluded.${column}`).join(', ')}`
const SESSION_NUMBER = '(SELECT number FROM sessions WHERE id = :id)'
const STORED_BYTES = '(SELECT coalesce(sum(length), 0) FROM blocks WHERE session_id = sessions.id) AS storedBytes'
/** Smaller is worse. */
const severityOf = (table: string) =>
  `CASE ${table}.kind WHEN 'error' THEN 1 WHEN 'request' THEN 2 WHEN 'console' THEN 3 WHEN 'rage' THEN 4 WHEN 'dead' THEN 5 ELSE 6 END`
const PROBLEM = `(
  SELECT json_object('at', at, 'kind', kind, 'label', label) FROM markers
  WHERE session_id = sessions.id AND kind != 'navigate'
  ORDER BY ${severityOf('markers')}, at
  LIMIT 1
) AS problem`
const SUMMARY_COLUMNS = `${SESSION_COLUMNS}, ${STORED_BYTES}, ${PROBLEM}`
const BLOCK_COLUMNS = 'ordinal, kind, object, offset, length, from_time AS "from", to_time AS "to"'

/** Owner of sessions that every viewer can see. */
export const EVERYONE = 'everyone'
const IS_VISIBLE = `(:viewer IS NULL OR sessions.id IN (SELECT session_id FROM owners WHERE owner IN (:viewer, '${EVERYONE}')))`

const MAX_CACHED_TEXTS = 50_000

/** A failure this close to a worse one is a symptom of it, like the clicks of someone who gets no answer. */
const SYMPTOM_WINDOW = 2000

export class SessionStore {
  private readonly database: Database
  private readonly objects: ObjectStore
  private readonly masterKey: Buffer
  private readonly keys = new Map<string, Buffer>()
  /** Most text a session shows has been stored for others before. */
  private readonly textIds = new Map<string, number>()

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

  /** The first to send something for a session owns it. Returns whether it belongs to this owner. */
  claim(sessionId: string, owner: string): boolean {
    const values = { id: sessionId, owner, now: Date.now() }
    this.database.run('INSERT OR IGNORE INTO owners VALUES (:id, :owner, :now)', values)
    return this.ownerOf(sessionId) === owner
  }

  ownerOf(sessionId: string): string | undefined {
    return this.database.get<{ owner: string }>('SELECT owner FROM owners WHERE session_id = :id', { id: sessionId })?.owner
  }

  /** Sessions that are too old, or the oldest ones if together they take up too much. Samples stay. */
  expired(before: number, maxBytes: number): string[] {
    const rows = this.database.all<{ id: string }>(
      `WITH totals AS (
         SELECT session_id AS id, created_at, sum((SELECT coalesce(sum(length), 0) FROM blocks WHERE blocks.session_id = owners.session_id))
           OVER (ORDER BY created_at DESC, session_id) AS total
         FROM owners WHERE owner != '${EVERYONE}'
       )
       SELECT id FROM totals WHERE created_at < :before OR total > :maxBytes`,
      { before, maxBytes },
    )
    return rows.map(({ id }) => id)
  }

  encodeBlock(sessionId: string, ordinal: number, json: string): Buffer | null {
    const key = this.keyFor(sessionId)
    return key && encrypt(zstdCompressSync(json), key, `${sessionId}/${ordinal}`)
  }

  /** Writes the blocks of many sessions as one object, then records where each of them is. */
  async save(updates: SessionUpdate[]): Promise<void> {
    const blocks = updates.flatMap(({ session, blocks }) => blocks.map((block) => ({ ...block, sessionId: session.id })))
    const object = `${Date.now()}-${randomUUID()}`
    if (blocks.length > 0) await this.objects.put(object, Buffer.concat(blocks.map(({ data }) => data)))

    try {
      this.database.transaction(() => this.saveAll(updates, blocks, object))
    } catch (error) {
      // The ids that were handed out in a failed transaction do not exist.
      this.textIds.clear()
      throw error
    }
  }

  /** A session may have been deleted while the object was being written. */
  private saveAll(updates: SessionUpdate[], blocks: (NewBlock & { sessionId: string })[], object: string): void {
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
  }

  get(sessionId: string): StoredSession | undefined {
    return this.database.get(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = :id`, { id: sessionId })
  }

  summary(sessionId: string): Omit<SessionSummary, 'isLive'> | undefined {
    const row = this.database.get<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} FROM sessions WHERE id = :id`, { id: sessionId })
    return row && toSummary(row)
  }

  list({ before, limit, viewer = null }: { before: number; limit: number; viewer?: string | null }): Omit<SessionSummary, 'isLive'>[] {
    const rows = this.database.all<SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM sessions
       WHERE started_at < :before AND ${IS_VISIBLE} ORDER BY started_at DESC LIMIT :limit`,
      { before, limit, viewer },
    )
    return rows.map(toSummary)
  }

  /** What went wrong in the latest sessions, without mere symptoms. */
  problems(sessionLimit: number, viewer: string | null = null): Occurrence[] {
    return this.database.all(
      `WITH latest AS (SELECT id, user, started_at, title FROM sessions WHERE ${IS_VISIBLE} ORDER BY started_at DESC LIMIT :sessionLimit)
       SELECT latest.id AS sessionId, user, started_at AS startedAt, title, min(at) AS at, kind, label
       FROM latest JOIN markers ON session_id = latest.id
       WHERE kind != 'navigate' AND NOT EXISTS (
         SELECT 1 FROM markers AS other
         WHERE other.session_id = markers.session_id
           AND other.at BETWEEN markers.at - :window AND markers.at + :window
           AND ${severityOf('other')} < ${severityOf('markers')}
       )
       GROUP BY latest.id, kind, label`,
      { sessionLimit, viewer, window: SYMPTOM_WINDOW },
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
       FROM moments JOIN texts ON texts.id = text_id WHERE session_number = ${SESSION_NUMBER} GROUP BY node_id`,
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

  search(query: string, limit: number, viewer: string | null = null): SearchHit[] {
    const words = query.match(/[\p{L}\p{N}]+/gu)
    if (!words) return []
    // The words have to appear together and in order. The last one may still be incomplete.
    const phrase = `"${words.join(' ')}" *`
    return this.database.all(
      `SELECT sessions.id AS sessionId, node_id AS nodeId, texts.text, from_time AS "from", to_time AS "to"
       FROM texts_index
       JOIN texts ON texts.id = texts_index.rowid
       JOIN moments ON text_id = texts.id
       JOIN sessions ON number = session_number
       WHERE texts_index MATCH :phrase AND ${IS_VISIBLE} ORDER BY from_time DESC LIMIT :limit`,
      { phrase, limit, viewer },
    )
  }

  /** Throws away the key first. From then on the stored blocks are noise, wherever copies of them may be. */
  async delete(sessionId: string): Promise<void> {
    const objects = new Set(this.blocks(sessionId).map(({ object }) => object))
    this.keys.delete(sessionId)
    this.textIds.clear()
    this.database.transaction(() => {
      this.database.run('INSERT OR IGNORE INTO deleted_sessions VALUES (:id)', { id: sessionId })
      this.database.run('DELETE FROM keys WHERE session_id = :id', { id: sessionId })
      this.database.run('DELETE FROM owners WHERE session_id = :id', { id: sessionId })
      const texts = this.database.all<{ id: number }>(
        `SELECT DISTINCT text_id AS id FROM moments WHERE session_number = ${SESSION_NUMBER}`,
        { id: sessionId },
      )
      this.database.run(`DELETE FROM moments WHERE session_number = ${SESSION_NUMBER}`, { id: sessionId })
      for (const { id } of texts) {
        this.database.run('DELETE FROM texts WHERE id = :id AND id NOT IN (SELECT text_id FROM moments WHERE text_id = :id)', { id })
      }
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

  private textId(text: string): number {
    const known = this.textIds.get(text)
    if (known !== undefined) return known
    const { id } =
      this.database.get<{ id: number }>('SELECT id FROM texts WHERE text = :text', { text }) ??
      this.database.get<{ id: number }>('INSERT INTO texts (text) VALUES (:text) RETURNING id', { text })!
    if (this.textIds.size >= MAX_CACHED_TEXTS) this.textIds.clear()
    this.textIds.set(text, id)
    return id
  }

  private saveUpdate({ session, markers, moments, activity }: SessionUpdate): void {
    this.database.run(SAVE_SESSION, session)
    const { id: sessionId } = session
    for (const { at, kind, label } of markers) {
      this.database.run('INSERT INTO markers VALUES (:sessionId, :at, :kind, :label)', { sessionId, at, kind, label })
    }
    if (moments.length === 0 && activity.size === 0) return
    const { number } = this.database.get<{ number: number }>(`SELECT ${SESSION_NUMBER} AS number`, { id: sessionId })!
    for (const { nodeId, text, from, to } of moments) {
      this.database.run(
        `INSERT INTO moments VALUES (:number, :nodeId, :from, :to, :textId)
         ON CONFLICT DO UPDATE SET to_time = excluded.to_time`,
        { number, nodeId, from, to, textId: this.textId(text) },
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

function toSummary({ problem, ...session }: SummaryRow): Omit<SessionSummary, 'isLive'> {
  return { ...session, problem: problem === null ? null : JSON.parse(problem) }
}
