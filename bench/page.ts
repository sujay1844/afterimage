import { type eventWithTime, record as rrwebRecord, Replayer } from 'rrweb'
import { VirtualPage } from '../src/engine/page.ts'
import { Player } from '../src/player/player.ts'
import { record } from '../src/recorder/record.ts'
import type { BlockInfo } from '../src/shared/protocol.ts'
import type { RecordedEvent } from '../src/shared/types.ts'
import { createRandom } from '../tests/random.ts'
import { fillPage, tick, type WorkloadName, workloads } from './workloads.ts'

export type Recorder = 'none' | 'ours' | 'rrweb'

const SESSION_SECONDS = 600
const CHECKPOINT_SECONDS = 30
const START = 1_700_000_000_000
const settle = () => new Promise((resolve) => setTimeout(resolve))
const rendered = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

/** Both mask what is typed, and neither records the console, canvas or network. */
const recorders: Record<Recorder, (emit: (event: unknown) => void) => void> = {
  none: () => {},
  ours: (emit) => record(document, emit),
  rrweb: (emit) => rrwebRecord({ emit, maskAllInputs: true }),
}

async function measureBytes(events: unknown[]) {
  const json = JSON.stringify(events)
  const compressed = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
  return { bytes: new Blob([json]).size, compressed: compressed.size }
}

const benchmarks = {
  /** Time until the recorder has taken its first snapshot. */
  async snapshot(recorder: Recorder) {
    fillPage()
    await rendered()
    const events: unknown[] = []
    const start = performance.now()
    recorders[recorder]((event) => events.push(event))
    return { time: performance.now() - start, ...(await measureBytes(events)) }
  },

  /** Time the page is busy with a change, including what the recorder does about it. */
  async workload(recorder: Recorder, name: WorkloadName) {
    if (name !== 'Add 1,000 rows') fillPage()
    const events: unknown[] = []
    recorders[recorder]((event) => events.push(event))
    await rendered()
    events.length = 0
    const start = performance.now()
    workloads[name]()
    // Observers run before the next task.
    await settle()
    const time = performance.now() - start
    await rendered()
    return { time, ...(await measureBytes(events)) }
  },

  /** Time until a jump into a ten-minute session is on the screen. */
  async seek(player: 'ours' | 'rrweb' | 'rrweb with checkpoints') {
    const recorded: { second: number; event: { timestamp: number } }[] = []
    let second = 0
    fillPage(500)
    recorders[player === 'ours' ? 'ours' : 'rrweb']((event) =>
      recorded.push({ second, event: event as { timestamp: number } }),
    )
    await settle()
    const random = createRandom(3)
    for (second = 1; second <= SESSION_SECONDS; second++) {
      tick(second, random)
      if (player === 'rrweb with checkpoints' && second % CHECKPOINT_SECONDS === 0) rrwebRecord.takeFullSnapshot(true)
      await settle()
    }
    const expected = document.querySelector('#app')!.textContent
    const events = recorded.map(({ second, event }, index) => ({ ...event, timestamp: START + second * 1000 + (index % 1000) / 1000 }))
    const size = await measureBytes(events)

    const container = document.createElement('div')
    container.style.cssText = 'position: fixed; inset: 0; background: white'
    document.body.replaceChildren(container)
    const open = player === 'ours' ? openOurs : openRrweb
    const { seek, read } = await open(events, container)

    const times: number[] = []
    for (const target of [590, 45, 320, 580, 130, 415, 599, 260]) {
      const start = performance.now()
      await seek(target * 1000)
      await rendered()
      times.push(performance.now() - start)
    }
    await seek(SESSION_SECONDS * 1000 + 1000)
    if (read() !== expected) throw new Error(`${player} does not show the final page`)
    return { times, ...size }
  },
}

async function openRrweb(events: unknown[], root: HTMLElement) {
  const replayer = new Replayer(events as eventWithTime[], { root, mouseTail: false })
  await rendered()
  return {
    seek: async (offset: number) => replayer.pause(offset),
    read: () => replayer.iframe.contentDocument!.querySelector('#app')!.textContent,
  }
}

async function openOurs(events: unknown[], container: HTMLElement) {
  const recorded = events as RecordedEvent[]
  const page = new VirtualPage()
  const stored: RecordedEvent[][] = []
  const blocks: BlockInfo[] = []
  const add = (kind: BlockInfo['kind'], content: RecordedEvent[]) => {
    const ordinal = stored.push(content) - 1
    blocks.push({ ordinal, kind, from: content[0]!.timestamp, to: content.at(-1)!.timestamp, length: 0 })
  }
  // The server saves every 5 seconds, and adds a checkpoint every 30.
  for (let second = 0; second <= SESSION_SECONDS; second += 5) {
    const from = START + second * 1000
    const content = recorded.filter(({ timestamp }) => timestamp >= from && timestamp < from + 5000)
    if (content.length === 0) continue
    content.forEach((event) => page.apply(event))
    add('events', content)
    const { timestamp } = content.at(-1)!
    if ((second + 5) % CHECKPOINT_SECONDS === 0) add('checkpoint', [{ type: 'snapshot', ...page.snapshot()!, timestamp }])
  }
  container.style.width = '100%'
  container.style.height = '100%'
  const player = new Player(container, {
    from: recorded[0]!.timestamp,
    to: recorded.at(-1)!.timestamp,
    blocks,
    idle: [],
    load: async (ordinal) => stored[ordinal]!,
  })
  return {
    seek: (offset: number) => player.seek(START + offset),
    read: () => player.stage.document!.querySelector('#app')!.textContent,
  }
}

export type Benchmarks = typeof benchmarks
Object.assign(window, { benchmarks })
