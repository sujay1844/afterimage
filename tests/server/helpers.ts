import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { Journal } from '../../src/server/ingest/journal.ts'
import { Pipeline } from '../../src/server/ingest/pipeline.ts'
import { Database } from '../../src/server/storage/database.ts'
import { FileStore } from '../../src/server/storage/object-store.ts'
import { SessionStore } from '../../src/server/storage/session-store.ts'
import type { Batch } from '../../src/shared/protocol.ts'
import type { EventData, RecordedEvent } from '../../src/shared/types.ts'

export const START = 1_700_000_000_000
export const SESSION = 'session-0001'
const folders: string[] = []
const backends: { database: Database; journal: Journal }[] = []

afterEach(async () => {
  for (const { database, journal } of backends.splice(0)) {
    await journal.close()
    database.close()
  }
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

export async function createFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'replay-test-'))
  folders.push(folder)
  return folder
}

export function openBackend(folder: string) {
  const database = new Database(join(folder, 'replay.sqlite'))
  const objects = new FileStore(join(folder, 'objects'))
  const store = new SessionStore(database, objects, Buffer.alloc(32, 7))
  const journal = new Journal(join(folder, 'journal'))
  const pipeline = new Pipeline(store, journal)
  backends.push({ database, journal })
  return { database, objects, store, pipeline }
}

export const at = (seconds: number, event: EventData): RecordedEvent => ({ ...event, timestamp: START + seconds * 1000 })

/** A page with one paragraph, whose text node has id 5. */
export const snapshot = (text: string): EventData => ({
  type: 'snapshot',
  document: {
    type: 'document',
    id: 1,
    childNodes: [
      {
        type: 'element',
        id: 2,
        tagName: 'html',
        attributes: {},
        childNodes: [
          {
            type: 'element',
            id: 3,
            tagName: 'body',
            attributes: {},
            childNodes: [
              { type: 'element', id: 4, tagName: 'p', attributes: {}, childNodes: [{ type: 'text', id: 5, text }] },
              {
                type: 'element',
                id: 6,
                tagName: 'button',
                attributes: {},
                childNodes: [{ type: 'text', id: 7, text: 'Pay' }],
              },
            ],
          },
        ],
      },
    ],
  },
  sheets: [],
  width: 800,
  height: 600,
  scroll: {},
})

export const setText = (text: string): EventData => ({ type: 'mutation', texts: [{ id: 5, text }] })

export const batch = (sequence: number, events: RecordedEvent[], sessionId = SESSION): Batch => ({
  sessionId,
  sequence,
  events,
})

export async function readAll(store: SessionStore, sessionId = SESSION): Promise<RecordedEvent[]> {
  const blocks = store.blocks(sessionId).filter(({ kind }) => kind === 'events')
  return (await Promise.all(blocks.map((block) => store.readEvents(sessionId, block)))).flat()
}

export async function readFiles(folder: string): Promise<string> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
  return (await Promise.all(files.map((file) => readFile(file, 'latin1')))).join('\n')
}
