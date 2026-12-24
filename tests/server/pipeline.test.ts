import { appendFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { VirtualPage } from '../../src/engine/page.ts'
import { Journal } from '../../src/server/ingest/journal.ts'
import { at, batch, createFolder, openBackend, readAll, readFiles, SESSION, setText, snapshot, START } from './helpers.ts'

const textAt = (events: Awaited<ReturnType<typeof readAll>>) => {
  const page = new VirtualPage()
  events.forEach((event) => page.apply(event))
  return page.get(5)?.text
}

describe('journal', () => {
  test('returns everything that was appended, and ignores a torn write', async () => {
    const folder = await createFolder()
    const journal = new Journal(folder)
    await journal.open()
    await Promise.all(['one', 'two', 'three'].map((text) => journal.append(Buffer.from(text))))
    await journal.close()
    const [file] = await readdir(folder)
    await appendFile(join(folder, file!), Buffer.from([200, 0, 0, 0, 1, 2, 3, 4, 5]))

    const reopened = new Journal(folder)
    const records = await reopened.open()
    await reopened.close()
    expect(records.map(String)).toEqual(['one', 'two', 'three'])
  })
})

describe('pipeline', () => {
  test('stores batches once and in order, however they arrive', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const batches = [
      batch(1, [at(0, snapshot('a'))]),
      batch(2, [at(1, setText('b'))]),
      batch(3, [at(2, setText('c'))]),
      batch(4, [at(3, setText('d'))]),
    ]
    for (const index of [0, 2, 0, 3, 1, 1, 2]) await pipeline.receive(batches[index]!, 'test')
    await pipeline.save()

    expect((await readAll(store)).map(({ timestamp }) => (timestamp - START) / 1000)).toEqual([0, 1, 2, 3])
    await pipeline.save(Date.now() + 11_000)
    await pipeline.receive(batch(5, [at(4, setText('e'))]), 'test')
    await pipeline.save()
    expect(store.get(SESSION)).toMatchObject({ eventCount: 5, lastSequence: 5, gapCount: 0 })
  })

  test('goes on without a batch that never arrives, even while others keep coming', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    await pipeline.receive(batch(3, [at(2, setText('c'))]), 'test')
    await pipeline.save()
    expect(store.get(SESSION)!.eventCount).toBe(1)

    const later = Date.now() + 11_000
    await pipeline.receive(batch(4, [at(3, setText('d'))]), 'test')
    await pipeline.save(later)
    await pipeline.save(later)
    expect(store.get(SESSION)).toMatchObject({ eventCount: 3, gapCount: 1 })
  })

  test('recovers acknowledged batches that were never saved', async () => {
    const folder = await createFolder()
    const first = openBackend(folder)
    await first.pipeline.recover()
    await first.pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    await first.pipeline.save()
    await first.pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')
    await first.pipeline.receive(batch(4, [at(3, setText('d'))]), 'test')
    // Batch 4 cannot be stored before batch 3, so saving must not lose it.
    await first.pipeline.save()

    const second = openBackend(folder)
    await second.pipeline.recover()
    await second.pipeline.receive(batch(3, [at(2, setText('c'))]), 'test')
    await second.pipeline.save()
    expect(textAt(await readAll(second.store))).toBe('d')
    expect(second.store.get(SESSION)).toMatchObject({ eventCount: 4, gapCount: 0 })
  })

  test('keeps everything when saving fails, and stores it the next time', async () => {
    const { pipeline, store, objects } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    vi.spyOn(objects, 'put').mockRejectedValueOnce(new Error('disk full'))
    await expect(pipeline.save()).rejects.toThrow('disk full')
    await pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')
    await pipeline.save()

    expect(textAt(await readAll(store))).toBe('b')
  })

  test('makes checkpoints that match a full replay', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const events = Array.from({ length: 200 }, (_, second) => at(second + 1, setText(`second ${second + 1}`)))
    await pipeline.receive(batch(1, [at(0, snapshot('start')), ...events]), 'test')
    await pipeline.save()
    const checkpoints = store.blocks(SESSION).filter(({ kind }) => kind === 'checkpoint')

    expect(checkpoints).toHaveLength(6)
    for (const checkpoint of checkpoints) {
      const [event] = await store.readEvents(SESSION, checkpoint)
      expect(textAt([event!])).toBe(`second ${(checkpoint.to - START) / 1000}`)
    }
  })

  test('continues a session that had already ended', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('same text'))]), 'test')
    await pipeline.save(Date.now() + 61_000)
    expect(pipeline.isActive(SESSION)).toBe(false)

    await pipeline.receive(batch(2, [at(90, setText('new text'))]), 'test')
    await pipeline.save()
    expect(textAt(await readAll(store))).toBe('new text')
    expect(store.get(SESSION)!.eventCount).toBe(2)
  })
})

describe('search', () => {
  test('finds text by phrase, with the time it was on the page', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(
      batch(1, [at(0, snapshot('Your basket')), at(5, setText('Payment failed. Try again')), at(9, setText('Thanks'))]),
      'test',
    )
    await pipeline.save()

    const seconds = ({ from, to }: { from: number; to: number }) => [(from - START) / 1000, (to - START) / 1000]
    expect(store.search('payment fai', 10).map(seconds)).toEqual([[5, 9]])
    expect(store.search('failed payment', 10)).toEqual([])
    expect(store.search('"; DROP TABLE', 10)).toEqual([])
    // Still on the page, but findable already.
    expect(store.search('thanks', 10)).toHaveLength(1)

    await pipeline.receive(batch(2, [at(20, setText('Bye'))]), 'test')
    await pipeline.save()
    expect(store.search('thanks', 10).map(seconds)).toEqual([[9, 20]])
  })
})

describe('insights', () => {
  test('notices rage clicks, dead clicks and errors', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const click = { type: 'click', id: 7, x: 10, y: 10 } as const
    await pipeline.receive(
      batch(1, [
        at(0, snapshot('a')),
        at(1, click),
        at(1.3, click),
        at(1.6, click),
        at(5, click),
        at(5.2, setText('reacted')),
        at(8, { type: 'error', message: 'Cannot pay' }),
      ]),
      'test',
    )
    await pipeline.save()

    expect(store.markers(SESSION).map(({ kind, label }) => [kind, label])).toEqual([
      ['dead', 'Pay'],
      ['rage', 'Pay'],
      ['error', 'Cannot pay'],
    ])
    expect(store.get(SESSION)).toMatchObject({ clickCount: 4, rageCount: 1, deadCount: 1, errorCount: 1 })
  })
})

describe('deleting', () => {
  test('leaves nothing readable, and refuses the session from then on', async () => {
    const folder = await createFolder()
    const { pipeline, store } = openBackend(folder)
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('zanzibar')), at(5, setText('madagascar'))]), 'test')
    await pipeline.receive(batch(1, [at(0, snapshot('reykjavik'))], 'session-0002'), 'test')
    await pipeline.save()
    expect(await readFiles(folder)).toContain('zanzibar')

    await pipeline.receive(batch(2, [at(9, setText('zanzibar again'))]), 'test')
    await pipeline.delete(SESSION)
    const files = await readFiles(folder)
    expect(files).not.toMatch(/zanzibar|madagascar/)
    expect(files).toContain('reykjavik')
    expect(await pipeline.receive(batch(3, [at(10, setText('late'))]), 'test')).toEqual({ status: 'deleted' })
    expect(await readAll(store, 'session-0002')).toHaveLength(1)
  })
})
