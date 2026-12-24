import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS sessions (
    number INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    user TEXT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    active_ms INTEGER NOT NULL DEFAULT 0,
    url TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    page_count INTEGER NOT NULL DEFAULT 0,
    user_agent TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    event_count INTEGER NOT NULL DEFAULT 0,
    click_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    rage_count INTEGER NOT NULL DEFAULT 0,
    dead_count INTEGER NOT NULL DEFAULT 0,
    gap_count INTEGER NOT NULL DEFAULT 0,
    last_sequence INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sessions_by_time ON sessions (started_at DESC);

  -- Without its key, everything stored for a session is unreadable.
  CREATE TABLE IF NOT EXISTS keys (session_id TEXT PRIMARY KEY, wrapped BLOB NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS deleted_sessions (id TEXT PRIMARY KEY) STRICT;

  CREATE TABLE IF NOT EXISTS blocks (
    session_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    kind TEXT NOT NULL,
    object TEXT NOT NULL,
    offset INTEGER NOT NULL,
    length INTEGER NOT NULL,
    from_time INTEGER NOT NULL,
    to_time INTEGER NOT NULL,
    PRIMARY KEY (session_id, ordinal)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS blocks_by_object ON blocks (object);

  CREATE TABLE IF NOT EXISTS markers (
    session_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    label TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS markers_by_session ON markers (session_id, at);

  CREATE TABLE IF NOT EXISTS activity (
    session_id TEXT NOT NULL,
    bucket INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (session_id, bucket)
  ) STRICT, WITHOUT ROWID;

  -- Visitors of a site mostly see the same text, so each text is stored and indexed once.
  CREATE TABLE IF NOT EXISTS texts (id INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE) STRICT;
  CREATE TABLE IF NOT EXISTS moments (
    session_number INTEGER NOT NULL,
    node_id INTEGER NOT NULL,
    from_time INTEGER NOT NULL,
    to_time INTEGER NOT NULL,
    text_id INTEGER NOT NULL,
    PRIMARY KEY (session_number, node_id, from_time, text_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS moments_by_text ON moments (text_id);
  CREATE VIRTUAL TABLE IF NOT EXISTS texts_index USING fts5(
    text, content='texts', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3'
  );
  INSERT INTO texts_index (texts_index, rank) VALUES ('secure-delete', 1);
  CREATE TRIGGER IF NOT EXISTS text_added AFTER INSERT ON texts BEGIN
    INSERT INTO texts_index (rowid, text) VALUES (new.id, new.text);
  END;
  CREATE TRIGGER IF NOT EXISTS text_deleted AFTER DELETE ON texts BEGIN
    INSERT INTO texts_index (texts_index, rowid, text) VALUES ('delete', old.id, old.text);
  END;
`

export type Row = Record<string, SQLInputValue>

export class Database {
  private readonly connection: DatabaseSync
  private readonly statements = new Map<string, ReturnType<DatabaseSync['prepare']>>()

  constructor(path: string) {
    this.connection = new DatabaseSync(path)
    // Deleted rows are overwritten, so private text does not linger in the file.
    this.connection.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;')
    this.connection.exec(SCHEMA)
  }

  run(sql: string, values: Row = {}): void {
    this.prepare(sql).run(values)
  }

  get<T>(sql: string, values: Row = {}): T | undefined {
    return this.prepare(sql).get(values) as T | undefined
  }

  all<T>(sql: string, values: Row = {}): T[] {
    return this.prepare(sql).all(values) as T[]
  }

  /** Either everything in the callback is stored, or nothing is. */
  transaction(work: () => void): void {
    this.connection.exec('BEGIN IMMEDIATE')
    try {
      work()
      this.connection.exec('COMMIT')
    } catch (error) {
      this.connection.exec('ROLLBACK')
      throw error
    }
  }

  /** Moves everything out of the journal file, including rows that have since been deleted. */
  checkpoint(): void {
    this.connection.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  close(): void {
    this.connection.close()
  }

  private prepare(sql: string) {
    const existing = this.statements.get(sql)
    if (existing) return existing
    const statement = this.connection.prepare(sql)
    this.statements.set(sql, statement)
    return statement
  }
}
