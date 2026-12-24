import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pay } from './demo.ts'
import { createHttpServer } from './http.ts'
import { Journal } from './ingest/journal.ts'
import { Pipeline } from './ingest/pipeline.ts'
import { Database } from './storage/database.ts'
import { FileStore } from './storage/object-store.ts'
import { SessionStore } from './storage/session-store.ts'
import { createKey } from './storage/vault.ts'

const { PORT = '4600', HOST = '127.0.0.1', DATA_DIR = 'data', WRITE_KEY = 'demo', MASTER_KEY, ALLOWED_HOSTS } = process.env
const SAVE_INTERVAL = 5000
const dist = resolve(import.meta.dirname, '../../dist')

await mkdir(DATA_DIR, { recursive: true })
const database = new Database(join(DATA_DIR, 'replay.sqlite'))
const store = new SessionStore(database, new FileStore(join(DATA_DIR, 'objects')), await loadMasterKey())
const pipeline = new Pipeline(store, new Journal(join(DATA_DIR, 'journal')))

const recovered = await pipeline.recover()
if (recovered > 0) console.log(`Recovered ${recovered} batches from the journal`)
const timer = setInterval(() => pipeline.save().catch((error) => console.error('Could not save:', error)), SAVE_INTERVAL)

const server = createHttpServer({
  store,
  pipeline,
  writeKey: WRITE_KEY,
  allowedHosts: ['localhost', '127.0.0.1', '[::1]', ...(ALLOWED_HOSTS?.split(',') ?? [])],
  routes: [['POST', '/shop/api/pay', pay]],
  folders: { '/': join(dist, 'dashboard'), '/shop': join(dist, 'shop'), '/recorder': join(dist, 'recorder') },
})
server.listen(Number(PORT), HOST, () => console.log(`Listening on http://localhost:${PORT}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutDown)

async function shutDown() {
  clearInterval(timer)
  server.close()
  server.closeAllConnections()
  await pipeline.close()
  database.close()
}

/** In production the key comes from the environment. For local use, one is created next to the data. */
async function loadMasterKey(): Promise<Buffer> {
  if (MASTER_KEY) {
    const key = Buffer.from(MASTER_KEY, 'base64')
    if (key.length !== 32) throw new Error('MASTER_KEY has to be 32 bytes, encoded as base64')
    return key
  }
  const path = join(DATA_DIR, 'master.key')
  const existing = await readFile(path).catch(() => null)
  if (existing) return existing
  const key = createKey()
  await writeFile(path, key, { mode: 0o600, flag: 'wx' })
  return key
}
