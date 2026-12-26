import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, test } from 'vitest'
import { createHttpServer } from '../../src/server/http.ts'
import { PublicDemo } from '../../src/server/public-demo.ts'
import type { RecordedEvent } from '../../src/shared/types.ts'
import { at, batch, createFolder, openBackend, readAll, SESSION, setText, snapshot } from './helpers.ts'

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function startServer(demo?: PublicDemo) {
  const folder = await createFolder()
  const backend = openBackend(folder)
  await backend.pipeline.recover()
  await mkdir(join(folder, 'site'))
  await writeFile(join(folder, 'site', 'index.html'), 'dashboard')
  const server = createHttpServer({
    ...backend,
    demo,
    writeKey: 'key',
    allowedHosts: ['localhost'],
    folders: { '/': join(folder, 'site') },
  })
  server.listen(0, 'localhost')
  await once(server, 'listening')
  cleanups.push(() => server.closeAllConnections(), () => server.close())
  const base = `http://localhost:${(server.address() as AddressInfo).port}`
  const send = (body: unknown, init: RequestInit = {}) =>
    fetch(`${base}/ingest?key=key`, { method: 'POST', body: JSON.stringify(body), ...init })
  return { ...backend, base, send }
}

describe('ingest', () => {
  test('accepts plain and compressed batches', async () => {
    const { send, pipeline, store } = await startServer()
    expect(await (await send(batch(1, [at(0, snapshot('a'))]))).json()).toEqual({ isWatched: false })
    const body = gzipSync(JSON.stringify(batch(2, [at(1, setText('b'))])))
    expect((await send(null, { body, headers: { 'Content-Encoding': 'gzip' } })).status).toBe(200)
    await pipeline.save()

    expect(await readAll(store)).toHaveLength(2)
  })

  test('refuses anything malformed without falling over', async () => {
    const { base, send } = await startServer()
    let deep: Record<string, unknown> = { type: 'text', id: 1, text: '' }
    for (let id = 2; id < 5000; id++) deep = { type: 'element', id, tagName: 'p', attributes: {}, childNodes: [deep] }
    const invalid = [
      null,
      { ...batch(1, []), sessionId: '../../etc' },
      { ...batch(0, []) },
      batch(1, [{ type: 'nonsense', timestamp: 1 } as never]),
      batch(1, [{ type: 'constructor', timestamp: 1 } as never]),
      batch(1, [at(0, { type: 'mutation', texts: [{ id: 1 }] } as never)]),
      batch(1, [at(0, { type: 'mutation', adds: [{ parentId: 1, nextId: null, node: { type: 'document', id: 9, childNodes: [] } }] } as never)]),
      batch(1, [at(0, { type: 'mutation', adds: [{ parentId: 1, nextId: null, node: deep }] } as never)]),
    ]
    for (const body of invalid) expect((await send(body)).status).toBe(400)
    expect((await send(null, { body: '{' })).status).toBe(400)
    const bomb = gzipSync(Buffer.alloc(80 * 1024 * 1024))
    expect((await send(null, { body: bomb, headers: { 'Content-Encoding': 'gzip' } })).status).toBe(400)
    expect((await fetch(`${base}/ingest?key=wrong`, { method: 'POST', body: '{}' })).status).toBe(401)
  })
})

describe('dashboard API', () => {
  test('serves sessions, blocks and search results', async () => {
    const { base, send } = await startServer()
    await send(batch(1, [at(0, { type: 'navigate', url: 'https://shop.test/cart', title: 'Cart' }), at(1, snapshot('hello world'))]))
    const detail = await (await fetch(`${base}/api/sessions/${SESSION}`)).json()
    expect(detail).toMatchObject({ url: 'https://shop.test/cart', title: 'Cart', isLive: true, width: 800, pageCount: 1 })
    await send({ ...batch(2, []), isLeaving: true })
    expect(await (await fetch(`${base}/api/sessions`)).json()).toMatchObject([{ id: SESSION, isLive: false }])
    expect(detail.blocks).toHaveLength(1)

    for (const encoding of ['identity', 'zstd']) {
      const block = await fetch(`${base}/api/sessions/${SESSION}/blocks/0`, { headers: { 'Accept-Encoding': encoding } })
      expect(await block.json()).toHaveLength(2)
    }
    await send(batch(3, [at(2, { type: 'request', method: 'POST', url: 'https://shop.test/pay', status: 500, duration: 9 })]))
    await fetch(`${base}/api/sessions/${SESSION}`)
    expect(await (await fetch(`${base}/api/sessions`)).json()).toMatchObject([
      { id: SESSION, problem: { kind: 'request', label: 'POST /pay 500' } },
    ])
    expect(await (await fetch(`${base}/api/search?q=hello`)).json()).toMatchObject([
      { session: { id: SESSION }, hits: [{ text: 'hello world' }] },
    ])
  })

  test('is not broken by times and sizes that the database cannot hold', async () => {
    const { base, send } = await startServer()
    const latest = 8.64e15
    const times = [{ ...at(0, snapshot('a')), timestamp: latest }, { type: 'focus', id: null, timestamp: 1 }, { type: 'focus', id: null, timestamp: latest }]
    expect((await send(batch(1, times as RecordedEvent[]))).status).toBe(200)
    expect((await send(batch(2, [at(1, { type: 'resize', width: 2 ** 60, height: 1 })]))).status).toBe(400)
    await fetch(`${base}/api/sessions/${SESSION}`)

    expect(await (await fetch(`${base}/api/sessions`)).json()).toMatchObject([{ id: SESSION, endedAt: latest }])
    expect((await fetch(`${base}/api/sessions/${SESSION}`, { method: 'DELETE' })).status).toBe(204)
  })

  test('streams a live session, and tells the recorder that it is watched', async () => {
    const { base, send } = await startServer()
    await send(batch(1, [at(0, snapshot('before'))]))
    const controller = new AbortController()
    cleanups.unshift(() => controller.abort())
    const response = await fetch(`${base}/api/sessions/${SESSION}/live`, { signal: controller.signal })
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    expect((await reader.read()).value).toMatch(/snapshot.*before/)

    expect(await (await send(batch(2, [at(1, setText('after'))]))).json()).toEqual({ isWatched: true })
    expect((await reader.read()).value).toContain('after')
  })

  test('is only reachable from its own address and pages', async () => {
    const { base, send } = await startServer()
    await send(batch(1, [at(0, snapshot('a'))]))
    const { port } = new URL(base)
    // What a website sees that points its own domain at this machine.
    const foreign = request({ port, host: 'localhost', path: '/api/sessions', headers: { Host: 'evil.test' } }).end()
    const [response] = await once(foreign, 'response')
    expect(response.statusCode).toBe(403)
    response.destroy()
    const crossSite = { method: 'DELETE', headers: { 'Sec-Fetch-Site': 'cross-site' } }
    expect((await fetch(`${base}/api/sessions/${SESSION}`, crossSite)).status).toBe(403)
    expect((await fetch(`${base}/api/sessions/${SESSION}`, { method: 'DELETE' })).status).toBe(204)
    expect((await fetch(`${base}/api/sessions/${SESSION}`)).status).toBe(404)
  })

  test('serves its files and nothing else', async () => {
    const { base } = await startServer()
    const page = await fetch(`${base}/sessions/some-id`)
    expect(await page.text()).toBe('dashboard')
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'")
    for (const path of ['/..%2freplay.sqlite', '/%2e%2e/replay.sqlite', '/missing.js', '/api/nope']) {
      expect((await fetch(base + path)).status).toBe(404)
    }
  })
})

describe('public demo', () => {
  const adminPassword = 'correct-horse-battery'
  const admin = { Authorization: `Basic ${Buffer.from(`me:${adminPassword}`).toString('base64')}` }
  const as = (visitor: string) => ({ Cookie: `other=1; visitor=${visitor}` })
  const [ada, ben] = [as('a'.repeat(32)), as('b'.repeat(32))]
  const visit = (id: string) =>
    batch(1, [at(0, snapshot(`words of ${id}`)), at(1, { type: 'error', message: `error of ${id}` })], id)

  async function startDemo() {
    const server = await startServer(new PublicDemo({ adminPassword, addressHeader: 'x-address' }))
    const visits = { 'visit-of-ada': ada, 'visit-of-ben': ben, 'visit-sample': as(adminPassword), 'visit-nobody': {}, 'visit-forged': as('everyone') }
    for (const [id, headers] of Object.entries(visits)) expect((await server.send(visit(id), { headers })).status).toBe(200)
    await server.pipeline.save()
    const get = (path: string, headers: Record<string, string>) => fetch(server.base + path, { headers })
    const idsIn = async (path: string, headers: Record<string, string>) =>
      [...new Set((await (await get(path, headers)).text()).match(/visit-[\w-]+/g))].sort()
    return { ...server, get, idsIn }
  }

  test('shows visitors the samples and their own visits, and the admin everything', async () => {
    const { get, idsIn } = await startDemo()
    for (const path of ['/api/sessions', '/api/problems', '/api/search?q=words']) {
      expect(await idsIn(path, ada)).toEqual(['visit-of-ada', 'visit-sample'])
      const strangers: Record<string, string>[] = [{}, as(''), as('everyone'), as('nobody'), { Authorization: 'Basic bWU6d3Jvbmc=' }]
      for (const stranger of strangers) {
        expect(await idsIn(path, stranger)).toEqual(['visit-sample'])
      }
      expect(await idsIn(path, admin)).toHaveLength(5)
    }
    for (const part of ['', '/blocks/0', '/steps', '/test', '/live']) {
      expect((await get(`/api/sessions/visit-of-ben${part}`, ada)).status).toBe(404)
    }
    expect((await get('/api/sessions/visit-of-ben', ben)).status).toBe(200)
    expect((await get('/login', ada)).status).toBe(401)
  })

  test('lets visitors change nothing but their own visits', async () => {
    const { base, send, store } = await startDemo()
    const remove = async (id: string, headers: Record<string, string>) =>
      (await fetch(`${base}/api/sessions/${id}`, { method: 'DELETE', headers })).status
    expect(await remove('visit-of-ben', ada)).toBe(404)
    expect(await remove('visit-sample', ada)).toBe(403)
    expect((await send(batch(2, [at(2, setText('x'))], 'visit-of-ben'), { headers: ada })).status).toBe(410)
    expect(await remove('visit-of-ada', ada)).toBe(204)
    expect((await send(visit('visit-of-ada'), { headers: ada })).status).toBe(410)
    expect(store.ownerOf('visit-of-ada')).toBeUndefined()
  })

  test('gives every browser a cookie of its own', async () => {
    const { get } = await startDemo()
    const cookie = async (headers = {}) => (await get('/', headers)).headers.get('set-cookie')
    expect(await cookie()).toMatch(/^visitor=[0-9a-f]{32};.*HttpOnly; Secure/)
    expect(await cookie()).not.toBe(await cookie())
    expect(await cookie(ada)).toBeNull()
  })

  test('limits what one address can use', async () => {
    const { send, get } = await startDemo()
    const headers = { ...ada, 'x-address': '1.1.1.1' }
    expect((await send(null, { body: ' '.repeat(1.1 * 1024 * 1024), headers })).status).toBe(413)
    const big = { body: ' '.repeat(0.9 * 1024 * 1024), headers }
    for (let index = 0; index < 3; index++) expect((await send(null, big)).status).toBe(400)
    expect((await send(null, big)).status).toBe(429)
    expect((await send(null, { ...big, headers: { 'x-address': '2.2.2.2' } })).status).toBe(400)

    const askOften = async () => {
      for (let index = 0; index < 61; index++) await get('/api/problems', headers)
    }
    await Promise.all(Array.from({ length: 10 }, askOften))
    expect((await get('/api/problems', headers)).status).toBe(429)
    expect((await get('/api/problems', ada)).status).toBe(200)
  })

  test('forgets old visits, and the oldest when there are too many, but no samples', async () => {
    const { store } = await startDemo()
    expect(store.expired(0, Number.MAX_SAFE_INTEGER)).toEqual([])
    expect(store.expired(Date.now() + 1, Number.MAX_SAFE_INTEGER)).toHaveLength(4)
    const [oldest, ...others] = store.expired(0, 0)
    expect([oldest, ...others]).not.toContain('visit-sample')
    expect(others).toHaveLength(3)
  })
})

test('loses nothing it acknowledged when the process is killed', async () => {
  const folder = await createFolder()
  const main = resolve(import.meta.dirname, '../../src/server/main.ts')
  const start = async () => {
    const child = spawn(process.execPath, [main], { env: { ...process.env, PORT: '4691', DATA_DIR: folder } })
    cleanups.push(() => child.kill('SIGKILL'))
    for await (const chunk of child.stdout) if (String(chunk).includes('Listening')) break
    return child
  }
  const send = (sequence: number) =>
    fetch('http://localhost:4691/ingest?key=demo', {
      method: 'POST',
      body: JSON.stringify(batch(sequence, [sequence === 1 ? at(0, snapshot('0')) : at(sequence, setText(String(sequence)))])),
    }).then(({ ok }) => ok, () => false)

  let sequence = 1
  for (let round = 0; round < 3; round++) {
    const child = await start()
    const killAt = Date.now() + 300 + round * 150
    while (Date.now() < killAt) if (await send(sequence)) sequence++
    child.kill('SIGKILL')
    await once(child, 'exit')
  }
  const child = await start()
  const detail = await (await fetch(`http://localhost:4691/api/sessions/${SESSION}`)).json()
  child.kill('SIGTERM')
  await once(child, 'exit')

  expect(sequence).toBeGreaterThan(10)
  // The last batch may have been stored without us hearing about it.
  expect([sequence - 1, sequence]).toContain(detail.eventCount)
  expect(detail.gapCount).toBe(0)
}, 30_000)
