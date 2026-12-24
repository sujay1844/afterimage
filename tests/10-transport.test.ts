import { beforeEach, expect, test, vi } from 'vitest'
import type { Batch } from '../src/shared/protocol.ts'
import type { RecordedEvent } from '../src/shared/types.ts'
import { wait } from './helpers.ts'

const received: { batch: Batch; isFinal: boolean }[] = []
let reply = () => Response.json({ isWatched: true })

/** The transport takes hold of fetch when it is loaded. */
async function createTransport() {
  vi.resetModules()
  vi.stubGlobal('fetch', async (_url: string, { body, keepalive }: { body: Blob | string; keepalive?: boolean }) => {
    const stream = typeof body === 'string' ? body : body.stream().pipeThrough(new DecompressionStream('gzip'))
    received.push({ batch: await new Response(stream).json(), isFinal: keepalive === true })
    return reply()
  })
  const { Transport } = await import('../src/recorder/transport.ts')
  vi.unstubAllGlobals()
  const options = { endpoint: '/ingest', sessionId: 'session-0001', lastSequence: 0, onSequence() {}, onStop() {} }
  return new Transport(options)
}

const log = (text: string): RecordedEvent => ({ type: 'console', level: 'log', text, timestamp: 1 })
const snapshot: RecordedEvent = {
  type: 'snapshot',
  document: { type: 'document', id: 1, childNodes: [] },
  sheets: [],
  width: 1,
  height: 1,
  scroll: {},
  timestamp: 1,
}

beforeEach(() => {
  sessionStorage.clear()
  received.length = 0
  reply = () => Response.json({ isWatched: true })
})

test('sends the snapshot at once, and survives an answer that is not ours', async () => {
  const transport = await createTransport()
  reply = () => new Response('<h1>Please sign in to the hotel</h1>')
  transport.add(snapshot)
  await wait(100)
  reply = () => Response.json({ isWatched: true })
  transport.add({ ...snapshot, timestamp: 2 })
  await wait(100)
  expect(received.map(({ batch }) => batch.sequence)).toEqual([1, 2])
})

test('sends as much as fits when the page closes, keeps everything, and takes nothing after that', async () => {
  const transport = await createTransport()
  transport.add(log('small'))
  transport.sendFinal()
  transport.add(log('x'.repeat(70_000)))
  transport.sendFinal({ isLeaving: true })
  transport.add(log('too late'))
  transport.sendFinal({ isLeaving: true })
  await wait()

  expect(received.filter(({ isFinal }) => isFinal).map(({ batch }) => batch.sequence)).toEqual([1, 1])
  const { queue } = JSON.parse(sessionStorage.getItem('replay:unsent')!)
  expect(queue.map(({ sequence }: { sequence: number }) => sequence)).toEqual([1, 2])
})
