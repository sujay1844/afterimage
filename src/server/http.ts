import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { gunzipSync, zstdDecompressSync } from 'node:zlib'
import { VirtualPage } from '../engine/page.ts'
import { toPlaywrightTest } from '../engine/playwright.ts'
import { StepReader } from '../engine/steps.ts'
import type { IngestReply, LiveMessage, Period, SearchResult, SessionDetail, SessionSummary } from '../shared/protocol.ts'
import { ACTIVITY_BUCKET, type Watcher } from './ingest/session.ts'
import type { Pipeline } from './ingest/pipeline.ts'
import { isBatch } from './ingest/validate.ts'
import { groupProblems } from './problems.ts'
import type { PublicDemo } from './public-demo.ts'
import { EVERYONE, type SessionStore } from './storage/session-store.ts'

const MAX_BODY = 10 * 1024 * 1024
const MAX_DECODED_BODY = 32 * 1024 * 1024
const ACTIVITY_SLICES = 120
const MIN_IDLE = 5000
const MAX_HITS = 200
/** Problems are looked for in this many sessions. */
const MAX_PROBLEM_SESSIONS = 1000

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

/** Recordings are untrusted. Their frames inherit this policy, so nothing in them can run, whatever they contain. */
const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "style-src * 'unsafe-inline'",
  'img-src * data: blob:',
  'font-src * data:',
  'media-src * data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ')

export type ServerOptions = {
  store: SessionStore
  pipeline: Pipeline
  /** Identifies the site that is allowed to send recordings. Not a secret. */
  writeKey: string
  /** Host names the dashboard may be opened under. */
  allowedHosts: string[]
  /** Built files, by the URL path they are served under. */
  folders: Record<string, string>
  /** Without it, whoever reaches the dashboard sees everything. */
  demo?: PublicDemo
  /** Extra endpoints, for the demo shop. */
  routes?: [method: string, pathname: string, handler: Handler][]
}

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Params = Record<string, string | undefined>
export type Handler = (request: IncomingMessage, response: ServerResponse, params: Params, url: URL) => Promise<void> | void

export function createHttpServer(options: ServerOptions): Server {
  const { store, pipeline, demo } = options
  const routes: (readonly [method: string, pattern: URLPattern, handler: Handler])[] = [
    ['POST', new URLPattern({ pathname: '/ingest' }), ingest],
    ['GET', new URLPattern({ pathname: '/api/sessions' }), listSessions],
    ['GET', new URLPattern({ pathname: '/api/sessions/:id' }), getSession],
    ['DELETE', new URLPattern({ pathname: '/api/sessions/:id' }), deleteSession],
    ['GET', new URLPattern({ pathname: '/api/sessions/:id/blocks/:ordinal' }), getBlock],
    ['GET', new URLPattern({ pathname: '/api/sessions/:id/live' }), watchSession],
    ['GET', new URLPattern({ pathname: '/api/sessions/:id/steps' }), getSteps],
    ['GET', new URLPattern({ pathname: '/api/sessions/:id/test' }), getTest],
    ['GET', new URLPattern({ pathname: '/api/search' }), search],
    ['GET', new URLPattern({ pathname: '/api/problems' }), listProblems],
    ...(options.routes ?? []).map(([method, pathname, handler]) => [method, new URLPattern({ pathname }), handler] as const),
  ]

  return createServer(async (request, response) => {
    try {
      await route(request, response)
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500
      if (status === 500) console.error(error)
      if (response.headersSent) return response.destroy()
      sendJson(response, { error: status === 500 ? 'Something went wrong' : (error as Error).message }, status)
    }
  })

  async function route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url!, 'http://localhost')
    if (demo && !demo.admits(request)) throw new HttpError(429, 'Too many requests')
    if (url.pathname === '/ingest') {
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Content-Encoding')
      if (request.method === 'OPTIONS') return void response.writeHead(204).end()
    } else {
      requireOwnPage(request)
    }

    const isRead = request.method === 'GET' || request.method === 'HEAD'
    const match = routes.find(([method, pattern]) => method === request.method && pattern.test(url))
    if (match) {
      const params: Params = match[1].exec(url)!.pathname.groups
      if (params.id !== undefined) requireVisible(request, params.id)
      return match[2](request, response, params, url)
    }
    if (demo && isRead && url.pathname === '/login') return logIn(request, response)
    if (isRead && !url.pathname.startsWith('/api/')) return sendFile(url.pathname, request, response)
    throw new HttpError(404, 'Not found')
  }

  function viewerOf(request: IncomingMessage): string | null {
    return demo ? demo.viewerOf(request) : null
  }

  function requireVisible(request: IncomingMessage, id: string) {
    const viewer = viewerOf(request)
    const owner = store.ownerOf(id)
    if (viewer !== null && owner !== viewer && owner !== EVERYONE) throw new HttpError(404, 'No such session')
  }

  function canDelete(request: IncomingMessage, id: string): boolean {
    return viewerOf(request) === null || store.ownerOf(id) !== EVERYONE
  }

  /** The browser asks for the password, and sends it along from then on. */
  function logIn(request: IncomingMessage, response: ServerResponse) {
    if (demo!.isAdmin(request)) return void response.writeHead(302, { Location: '/' }).end()
    response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Afterimage"' }).end()
  }

  /** Other websites must not be able to reach the dashboard through the user's browser. */
  function requireOwnPage({ headers }: IncomingMessage) {
    const host = URL.parse(`http://${headers.host}`)?.hostname ?? ''
    if (!options.allowedHosts.includes(host)) throw new HttpError(403, 'Unknown host')
  }

  function requireSameOrigin({ headers }: IncomingMessage) {
    const site = headers['sec-fetch-site']
    if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request')
  }

  async function ingest(request: IncomingMessage, response: ServerResponse, _params: Params, url: URL) {
    if (url.searchParams.get('key') !== options.writeKey) throw new HttpError(401, 'Unknown write key')
    const body = await readBody(request, demo?.maxBatchBytes)
    if (demo && !demo.admitsUpload(request, body.length)) throw new HttpError(429, 'Too much data')
    const batch = parseJson(body)
    if (!isBatch(batch)) throw new HttpError(400, 'Invalid batch')
    if (demo && (store.isDeleted(batch.sessionId) || !store.claim(batch.sessionId, demo.ownerOf(request)))) {
      throw new HttpError(410, 'This session is not accepted')
    }

    const received = await pipeline.receive(batch, request.headers['user-agent'] ?? '')
    if (received.status === 'busy') throw new HttpError(503, 'Too many batches are waiting for a missing one')
    if (received.status !== 'accepted') throw new HttpError(410, 'This session is not accepted any more')
    sendJson(response, { isWatched: received.session.watchers.size > 0 } satisfies IngestReply)
  }

  async function listSessions(request: IncomingMessage, response: ServerResponse, _params: Params, { searchParams }: URL) {
    const before = Number(searchParams.get('before')) || Number.MAX_SAFE_INTEGER
    const sessions = store.list({ before, limit: 100, viewer: viewerOf(request) })
    sendJson(response, await Promise.all(sessions.map(withStatus)))
  }

  function listProblems(request: IncomingMessage, response: ServerResponse) {
    sendJson(response, groupProblems(store.problems(MAX_PROBLEM_SESSIONS, viewerOf(request))))
  }

  async function getSession(request: IncomingMessage, response: ServerResponse, { id = '' }: Params) {
    if (pipeline.isActive(id)) await pipeline.save()
    const session = store.summary(id)
    if (!session) throw new HttpError(404, 'No such session')
    const activity = store.activity(id)
    sendJson(response, {
      ...(await withStatus(session)),
      markers: store.markers(id),
      blocks: store.blocks(id).map(({ ordinal, kind, from, to, length }) => ({ ordinal, kind, from, to, length })),
      activity: toSlices(activity, session.endedAt - session.startedAt),
      idle: findIdle(activity, session),
      canDelete: canDelete(request, id),
    } satisfies SessionDetail)
  }

  async function deleteSession(request: IncomingMessage, response: ServerResponse, { id = '' }: Params) {
    requireSameOrigin(request)
    if (!canDelete(request, id)) throw new HttpError(403, 'Samples cannot be deleted')
    await pipeline.delete(id)
    response.writeHead(204).end()
  }

  async function getBlock(request: IncomingMessage, response: ServerResponse, { id = '', ordinal }: Params) {
    const block = store.block(id, Number(ordinal))
    const data = block && (await store.readCompressed(id, block))
    if (!data) throw new HttpError(404, 'No such block')

    // Blocks never change, but the browser must not keep them after the session is deleted.
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' }
    const acceptsZstd = /\bzstd\b/.test(String(request.headers['accept-encoding']))
    if (acceptsZstd) response.writeHead(200, { ...headers, 'Content-Encoding': 'zstd' }).end(data)
    else response.writeHead(200, headers).end(zstdDecompressSync(data))
  }

  async function getSteps(_request: IncomingMessage, response: ServerResponse, { id = '' }: Params) {
    sendJson(response, await readSteps(id))
  }

  async function getTest(request: IncomingMessage, response: ServerResponse, { id = '' }: Params) {
    const steps = await readSteps(id)
    const first = steps.find((step) => step.kind === 'navigate')
    const protocol = request.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
    const source = `${protocol}://${request.headers.host}/sessions/${id}`
    const test = toPlaywrightTest(steps, { title: first?.title || 'Recorded session', source })
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(test)
  }

  async function readSteps(id: string) {
    if (pipeline.isActive(id)) await pipeline.save()
    if (!store.get(id)) throw new HttpError(404, 'No such session')
    const page = new VirtualPage()
    const reader = new StepReader(page)
    for (const block of store.blocks(id)) {
      if (block.kind !== 'events') continue
      for (const event of await store.readEvents(id, block)) {
        page.apply(event)
        reader.read(event)
      }
    }
    return reader.steps
  }

  /** Streams the page as it is now, followed by every event as it arrives. */
  async function watchSession(request: IncomingMessage, response: ServerResponse, { id = '' }: Params) {
    const session = await pipeline.active(id)
    if (!session) throw new HttpError(404, 'This session is not live')

    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    const send = (message: LiveMessage) => response.write(`data: ${JSON.stringify(message)}\n\n`)
    const watcher: Watcher = {
      onEvents: (events) => send({ type: 'events', events }),
      onEnd: () => {
        send({ type: 'end' })
        response.end()
      },
    }
    const snapshot = session.currentSnapshot()
    if (snapshot) watcher.onEvents([snapshot])
    session.watchers.add(watcher)
    request.on('close', () => session.watchers.delete(watcher))
  }

  async function search(request: IncomingMessage, response: ServerResponse, _params: Params, { searchParams }: URL) {
    const hits = Object.groupBy(store.search(searchParams.get('q') ?? '', MAX_HITS, viewerOf(request)), ({ sessionId }) => sessionId)
    const results = Object.entries(hits).map(async ([id, found]): Promise<SearchResult | null> => {
      const session = store.summary(id)
      return session ? { session: await withStatus(session), hits: found!.toSorted((a, b) => a.from - b.from) } : null
    })
    sendJson(response, (await Promise.all(results)).filter((result) => result !== null))
  }

  async function withStatus(session: Omit<SessionSummary, 'isLive'>): Promise<SessionSummary> {
    return { ...session, isLive: await pipeline.isLive(session.id) }
  }

  async function sendFile(pathname: string, request: IncomingMessage, response: ServerResponse) {
    const prefix = Object.keys(options.folders)
      .toSorted((a, b) => b.length - a.length)
      .find((candidate) => pathname.startsWith(candidate))
    if (!prefix) throw new HttpError(404, 'Not found')

    const folder = options.folders[prefix]!
    const path = join(folder, normalize(`/${decodeURIComponent(pathname.slice(prefix.length))}`))
    // Addresses without an extension belong to the app's own router.
    const file = extname(path) ? path : join(folder, 'index.html')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) throw new HttpError(404, 'Not found')
    const cookie = extname(file) === '.html' && demo?.newCookie(request)
    response.writeHead(200, {
      ...(cookie && { 'Set-Cookie': cookie }),
      'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...(prefix === '/' ? { 'Content-Security-Policy': PAGE_POLICY } : {}),
    })
    createReadStream(file).pipe(response)
  }
}

export async function readJson(request: IncomingMessage): Promise<unknown> {
  return parseJson(await readBody(request))
}

async function readBody(request: IncomingMessage, maxBytes = MAX_DECODED_BODY): Promise<Buffer> {
  const maxSent = Math.min(maxBytes, MAX_BODY)
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    length += chunk.length
    if (length <= maxSent) chunks.push(chunk)
  }
  // Only now, because the sender does not hear an answer that comes in the middle of its request.
  if (length > maxSent) throw new HttpError(413, 'Batch too large')
  const body = Buffer.concat(chunks)
  if (request.headers['content-encoding'] !== 'gzip') return body
  try {
    return gunzipSync(body, { maxOutputLength: maxBytes })
  } catch {
    throw new HttpError(400, 'Unreadable batch')
  }
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString())
  } catch {
    throw new HttpError(400, 'Unreadable batch')
  }
}

function toSlices(activity: { bucket: number; count: number }[], duration: number): number[] {
  const slices = new Array<number>(ACTIVITY_SLICES).fill(0)
  for (const { bucket, count } of activity) {
    const position = (bucket * ACTIVITY_BUCKET) / Math.max(duration, 1)
    slices[Math.min(Math.floor(position * ACTIVITY_SLICES), ACTIVITY_SLICES - 1)]! += count
  }
  const highest = Math.max(...slices, 1)
  return slices.map((count) => count / highest)
}

function findIdle(activity: { bucket: number }[], { startedAt, endedAt }: SessionSummary | Omit<SessionSummary, 'isLive'>): Period[] {
  const active = activity.map(({ bucket }) => startedAt + bucket * ACTIVITY_BUCKET)
  const ends = [startedAt, ...active.map((from) => from + ACTIVITY_BUCKET)]
  return [...active, endedAt]
    .map((to, index) => ({ from: ends[index]!, to }))
    .filter(({ from, to }) => to - from >= MIN_IDLE)
}

export function sendJson(response: ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}
