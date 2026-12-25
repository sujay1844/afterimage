import { afterEach, describe, expect, test } from 'vitest'
import { VirtualPage } from '../src/engine/page.ts'
import { Player, type Recording } from '../src/player/player.ts'
import { applyEvent } from '../src/replayer/apply.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import { Mirror } from '../src/shared/mirror.ts'
import type { BlockInfo } from '../src/shared/protocol.ts'
import type { EventData, RecordedEvent, SnapshotEvent } from '../src/shared/types.ts'
import { mirrorPage, openPage, outline, wait } from './helpers.ts'
import { createRandom, editRandomly } from './random.ts'

const START = 1_700_000_000_000
const players: Player[] = []
afterEach(() => players.splice(0).forEach((player) => player.destroy()))

/** Cuts events into blocks and checkpoints, like the server does. */
function toRecording(events: RecordedEvent[], blockSize: number, blocksPerCheckpoint = 3) {
  const page = new VirtualPage()
  const stored: RecordedEvent[][] = []
  const blocks: BlockInfo[] = []
  const loaded: number[] = []
  const add = (kind: BlockInfo['kind'], content: RecordedEvent[]) => {
    const ordinal = stored.push(content) - 1
    blocks.push({ ordinal, kind, from: content[0]!.timestamp, to: content.at(-1)!.timestamp, length: 0 })
  }
  for (let index = 0; index < events.length; index += blockSize) {
    const content = events.slice(index, index + blockSize)
    content.forEach((event) => page.apply(event))
    add('events', content)
    const isDue = (index / blockSize + 1) % blocksPerCheckpoint === 0
    if (isDue) add('checkpoint', [{ type: 'snapshot', ...page.snapshot()!, timestamp: content.at(-1)!.timestamp }])
  }
  const recording: Recording = {
    from: events[0]!.timestamp,
    to: events.at(-1)!.timestamp,
    blocks,
    idle: [],
    async load(ordinal) {
      loaded.push(ordinal)
      await wait(ordinal % 3)
      return structuredClone(stored[ordinal]!)
    },
  }
  return { recording, loaded }
}

function openPlayer(recording: Recording): Player {
  const container = document.createElement('div')
  container.style.cssText = 'width: 400px; height: 300px'
  document.body.append(container)
  const player = new Player(container, recording)
  players.push(player)
  return player
}

/** What the page looked like at a given time, found by applying every event before it. */
function expectedAt(events: RecordedEvent[], time: number): string[] {
  const target = openPage()
  const page = new PageBuilder(target, new Mirror())
  for (const event of events) if (event.timestamp <= time) applyEvent(event, page)
  return outline(target)
}

/** Without what only the player adds. */
const shown = (player: Player) =>
  outline(player.stage.document!).map((line) => line.replaceAll(/ data-replay-(hover|focus)[a-z-]*=/g, ''))

const timed = (events: EventData[], step: number) =>
  events.map((event, index): RecordedEvent => ({ ...event, timestamp: START + index * step }))

async function recordRandomEdits(seed: number): Promise<RecordedEvent[]> {
  const { source, events } = mirrorPage('<!DOCTYPE html><body><div><p>one</p><p>two</p></div><ul><li>a</li></ul>')
  const random = createRandom(seed)
  const detached: Node[] = []
  for (let round = 0; round < 40; round++) {
    for (let edit = 0; edit < 5; edit++) editRandomly(source, detached, random)
    await wait()
  }
  return timed(events, 100)
}

describe('seeking', () => {
  test.each([1, 2, 3, 4, 5, 6])('shows the same page as playing everything before it (seed %i)', async (seed) => {
    const events = await recordRandomEdits(seed)
    const random = createRandom(seed + 100)
    const { recording } = toRecording(events, 1 + random(6))
    const player = openPlayer(recording)
    for (let jump = 0; jump < 15; jump++) {
      const time = START + random(events.length) * 100 + random(100)
      await player.seek(time)
      expect(shown(player)).toEqual(expectedAt(events, player.time))
    }
  })

  test('can look at another moment without going there', async () => {
    const events = await recordRandomEdits(4)
    const { recording, loaded } = toRecording(events, 3)
    const player = openPlayer(recording)
    await player.seek(START + 700)
    const downloads = loaded.length
    for (const time of [START + 3000, START + 200, recording.to]) {
      const target = openPage()
      applyEvent((await player.snapshotAt(time))!, new PageBuilder(target, new Mirror()))
      expect(outline(target)).toEqual(expectedAt(events, time))
    }
    expect(player.time).toBe(START + 700)
    expect(shown(player)).toEqual(expectedAt(events, START + 700))
    // What has been downloaded for one is there for the other.
    expect(new Set(loaded).size).toBe(loaded.length)
    expect(loaded.length).toBeGreaterThan(downloads)
  })

  test('loads one checkpoint and what follows it, however late in the session', async () => {
    const events = await recordRandomEdits(1)
    const { recording, loaded } = toRecording(events, 2)
    await openPlayer({ ...recording, blocks: recording.blocks }).seek(recording.to - 100)

    expect(recording.blocks.length).toBeGreaterThan(20)
    expect(loaded.length).toBeLessThanOrEqual(5)
  })

  test('lets the last of several seeks win', async () => {
    const events = await recordRandomEdits(2)
    const { recording } = toRecording(events, 3)
    let delay = 60
    // The later a block is asked for, the sooner it arrives.
    const load = (ordinal: number) => wait((delay -= 5)).then(() => recording.load(ordinal))
    const player = openPlayer({ ...recording, load })
    const times = [3000, 200, 2500, 1100].map((offset) => START + offset)
    await Promise.all(times.map((time) => player.seek(time)))

    expect(player.time).toBe(START + 1100)
    expect(shown(player)).toEqual(expectedAt(events, player.time))
  })

  test('says why a recording cannot be loaded, and can try again', async () => {
    const events = await recordRandomEdits(3)
    const { recording } = toRecording(events, 5)
    let isOnline = false
    const load = (ordinal: number) => (isOnline ? recording.load(ordinal) : Promise.reject(new Error('Offline')))
    const player = openPlayer({ ...recording, load })
    await player.seek(START + 500)
    expect(player.state).toMatchObject({ status: 'paused', error: 'Offline' })

    isOnline = true
    await player.seek(START + 500)
    expect(player.state.error).toBeNull()
    expect(shown(player)).toEqual(expectedAt(events, START + 500))
  })
})

describe('playing', () => {
  const page = (count: number): EventData => ({ type: 'mutation', texts: [{ id: 5, text: String(count) }] })
  const element = (id: number, tagName: string, childNodes: object[]) =>
    ({ type: 'element', id, tagName, attributes: {}, childNodes }) as never
  const first: EventData = {
    type: 'snapshot',
    document: {
      type: 'document',
      id: 1,
      childNodes: [element(2, 'html', [element(3, 'body', [element(4, 'p', [{ type: 'text', id: 5, text: '0' }])])])],
    },
    sheets: [],
    width: 800,
    height: 600,
    scroll: {},
  }
  const textOf = (player: Player) => player.stage.document?.querySelector('p')?.textContent

  const count = (length: number) => [first, ...Array.from({ length }, (_, index) => page(index + 1))]

  test('does not hang on a visit without any length', async () => {
    const player = openPlayer(toRecording(timed([first], 100), 1).recording)
    player.playFrom(START)
    await expect.poll(() => player.state.status).toBe('ended')
    player.play()
    await wait(20)
    expect(player.state.status).toBe('ended')
    expect(textOf(player)).toBe('0')
  })

  test('does what was asked last, however slow loading is', async () => {
    const { recording } = toRecording(timed(count(60), 100), 5)
    const load = (ordinal: number) => wait(150).then(() => recording.load(ordinal))
    const player = openPlayer({ ...recording, load })
    const settled = async () => {
      await wait(400)
      const { time } = player
      await wait(100)
      return { status: player.state.status, isMoving: player.time !== time }
    }

    void player.seek(START + 1000)
    player.play()
    expect(await settled()).toEqual({ status: 'playing', isMoving: true })
    void player.seek(START + 3000)
    player.pause()
    expect(await settled()).toEqual({ status: 'paused', isMoving: false })
    player.playFrom(START + 4000)
    void player.seek(START + 200)
    expect(await settled()).toEqual({ status: 'playing', isMoving: true })
    player.pause()
    expect(textOf(player)).toBe(String(Math.floor((player.time - START) / 100)))
  })

  test('is not disturbed by a download that no longer matters', async () => {
    const { recording } = toRecording(timed(count(60), 100), 5)
    const load = async (ordinal: number) => {
      if (ordinal > 4) await wait(150)
      if (ordinal === 5) throw new Error('Offline')
      return recording.load(ordinal)
    }
    const player = openPlayer({ ...recording, load })
    player.playFrom(START)
    await wait(80)
    void player.seek(START + 5000)
    await wait(400)
    expect(player.state).toMatchObject({ status: 'playing', error: null })
    player.pause()

    void player.seek(START + 1700)
    await player.seek(START + 5000)
    await wait(150)
    expect(player.state.status).toBe('paused')
  })

  test('plays everything it has before it reports a failed download', async () => {
    const { recording } = toRecording(timed(count(60), 100), 5)
    const load = (ordinal: number) => (ordinal === 5 ? Promise.reject(new Error('Offline')) : recording.load(ordinal))
    const player = openPlayer({ ...recording, load })
    player.playFrom(START)
    await wait(300)
    expect(player.state).toMatchObject({ status: 'playing', error: null })
    await expect.poll(() => player.state.error, { timeout: 5000 }).toBe('Offline')
    expect(player.time).toBe(START + 2000)
  })

  test('plays from where it was sent after it had ended', async () => {
    const { recording } = toRecording(timed(count(60), 100), 5)
    const player = openPlayer(recording)
    await player.seek(recording.to)
    expect(player.state.status).toBe('ended')
    void player.seek(START + 3000)
    player.play()
    await wait(200)
    expect(player.time).toBeGreaterThan(START + 3000)
  })

  test('says so when a page cannot be shown at all', async () => {
    const broken = structuredClone(first) as SnapshotEvent
    Object.assign(broken.document.childNodes[0]!, { attributes: { 'a b': '' } })
    const player = openPlayer(toRecording(timed([broken, page(1)], 100), 5).recording)
    expect(await player.seek(START)).toBe(false)
    expect(player.state).toMatchObject({ status: 'paused', error: expect.any(String) })
  })

  test('goes on after an event that makes no sense', async () => {
    const events = timed(count(10), 50)
    events[3] = { type: 'mutation', adds: [{ parentId: 5, nextId: null, node: 4 }], timestamp: events[3]!.timestamp }
    const player = openPlayer(toRecording(events, 20).recording)
    await player.seek(START)
    player.play()
    await expect.poll(() => player.state.status, { timeout: 3000 }).toBe('ended')
    expect(textOf(player)).toBe('10')
  })

  test('keeps few pages while seeking quickly, and brings a search hit into view', async () => {
    const events = timed(count(40), 100)
    const player = openPlayer(toRecording(events, 5).recording)
    for (let offset = 3900; offset > 0; offset -= 100) await player.seek(START + offset)
    const viewport = player.stage.document!.defaultView!.frameElement!.parentElement!
    expect(viewport.querySelectorAll('iframe').length).toBeLessThanOrEqual(3)
    await expect.poll(() => viewport.querySelectorAll('iframe').length).toBe(1)

    const { document } = player.stage
    document!.body.insertAdjacentHTML('afterbegin', '<div style="height: 4000px"></div>')
    player.stage.highlight(4)
    const { top } = document!.querySelector('p')!.getBoundingClientRect()
    expect(top).toBeGreaterThan(0)
    expect(top).toBeLessThan(600)
  })

  test('keeps time, at any speed, and stops at the end', async () => {
    const events = timed([first, ...Array.from({ length: 40 }, (_, index) => page(index + 1))], 100)
    const player = openPlayer(toRecording(events, 5).recording)
    await player.seek(START)
    player.setSpeed(4)
    player.play()
    await wait(400)
    const elapsed = player.time - START
    expect(elapsed).toBeGreaterThan(1000)
    expect(elapsed).toBeLessThan(2400)
    expect(textOf(player)).toBe(String(Math.floor((player.time - START) / 100)))

    await expect.poll(() => player.state.status, { timeout: 3000 }).toBe('ended')
    expect(textOf(player)).toBe('40')
  })

  test('hurries through stretches where nothing happened', async () => {
    const events: RecordedEvent[] = [
      { ...first, timestamp: START },
      { ...page(1), timestamp: START + 60_000 },
    ]
    const player = openPlayer({ ...toRecording(events, 5).recording, idle: [{ from: START, to: START + 60_000 }] })
    await player.seek(START)
    player.play()
    await expect.poll(() => player.state.isSkipping).toBe(true)
    await expect.poll(() => player.state.status, { timeout: 3000 }).toBe('ended')
  })

  test('moves the cursor between recorded positions, and hovers what is under it', async () => {
    const events: RecordedEvent[] = [
      { ...first, timestamp: START },
      { type: 'mouse', points: [[20, 20, 400], [60, 24, 300]], timestamp: START + 500 },
      { ...page(1), timestamp: START + 1000 },
    ]
    const player = openPlayer(toRecording(events, 5, 1).recording)
    await player.seek(START + 150)
    expect(player.stage.document!.querySelector('p')!.hasAttribute('data-replay-hover')).toBe(true)
    // The checkpoint at the end still knows about the cursor.
    await player.seek(START + 1000)
    const cursor = document.body.lastElementChild!.shadowRoot!.querySelector<HTMLElement>('.cursor')!
    expect(cursor.hidden).toBe(false)
    expect(cursor.style.translate).toBe('60px 24px')
  })

  test('hovers a web component, inside and around its contents', () => {
    const player = openPlayer(toRecording(timed([first], 100), 5).recording)
    const root = {
      type: 'shadow' as const,
      id: 12,
      childNodes: [element(13, 'style', [{ type: 'text', id: 14, text: ':host { display: block; padding: 50px }' }]), element(15, 'button', [])],
    }
    const host = { type: 'element' as const, id: 11, tagName: 'my-picker', attributes: {}, childNodes: [], root }
    player.stage.show({ ...first, timestamp: START } as SnapshotEvent)
    player.stage.apply({ type: 'mutation', adds: [{ parentId: 3, nextId: 4, node: host }], timestamp: START })
    const picker = player.stage.document!.querySelector('my-picker')!
    const button = picker.shadowRoot!.querySelector('button')!
    player.stage.movePointer({ x: 20, y: 20 })
    expect([picker, button].map((node) => node.hasAttribute('data-replay-hover'))).toEqual([true, false])
    player.stage.movePointer({ x: 62, y: 62 })
    expect([picker, button].map((node) => node.hasAttribute('data-replay-hover'))).toEqual([true, true])
  })

  test('follows a live session', async () => {
    const player = openPlayer({ from: 0, to: 0, blocks: [], idle: [], load: () => Promise.resolve([]) })
    const now = Date.now()
    player.follow([{ ...first, timestamp: now }])
    for (let count = 1; count <= 10; count++) {
      await wait(100)
      player.follow([{ ...page(count), timestamp: now + count * 100 }])
    }
    const shown = Number(textOf(player))
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThan(10)
    // Nothing else happens, and still the last change has to show up.
    await expect.poll(() => textOf(player), { timeout: 2000 }).toBe('10')
  })
})
