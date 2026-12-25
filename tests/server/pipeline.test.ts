import { appendFile, type FileHandle, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { VirtualPage } from '../../src/engine/page.ts'
import type { EventData, SerializedChild } from '../../src/shared/types.ts'
import { Journal } from '../../src/server/ingest/journal.ts'
import { groupProblems } from '../../src/server/problems.ts'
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

  test('ignores zeros that a power cut left behind', async () => {
    const folder = await createFolder()
    await writeFile(join(folder, '0000000001.log'), Buffer.alloc(64))
    const journal = new Journal(folder)
    expect(await journal.open()).toEqual([])
    await journal.close()
  })

  test('starts a new file after a failed write, so that later records can be read', async () => {
    const folder = await createFolder()
    const journal = new Journal(folder)
    await journal.open()
    const { file } = journal as unknown as { file: FileHandle }
    vi.spyOn(file, 'datasync').mockRejectedValueOnce(new Error('disk full'))
    await expect(journal.append(Buffer.from('lost'))).rejects.toThrow('disk full')
    await appendFile(join(folder, (await readdir(folder))[0]!), Buffer.from([1, 2, 3]))
    await journal.append(Buffer.from('kept'))
    await journal.close()

    const reopened = new Journal(folder)
    expect((await reopened.open()).map(String)).toContain('kept')
    await reopened.close()
  })

  test('rotates while records keep coming, without losing any', async () => {
    const folder = await createFolder()
    const journal = new Journal(folder)
    await journal.open()
    let isDone = false
    const texts = Array.from({ length: 4 }, async (_, writer) => {
      const written: string[] = []
      for (let index = 0; !isDone; index++) {
        const text = `${writer}-${index}`
        await journal.append(Buffer.from(text))
        written.push(text)
      }
      return written
    })
    for (let round = 0; round < 5; round++) await journal.rotate()
    isDone = true
    const written = (await Promise.all(texts)).flat()
    await journal.close()

    const reopened = new Journal(folder)
    expect((await reopened.open()).map(String).sort()).toEqual(written.sort())
    await reopened.close()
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

  test('stores everyone else when one session is broken, also after a restart', async () => {
    const folder = await createFolder()
    const first = openBackend(folder)
    await first.pipeline.recover()
    const odd = at(1, { type: 'mutation', adds: [{ parentId: 3, nextId: null, node: { type: 'element', id: 1.5, tagName: 'p', attributes: {}, childNodes: [{ type: 'text', id: 90, text: 'odd' }] } }] })
    // Every batch nests the page deeper, until it cannot be written down any more.
    let tree: SerializedChild = { type: 'text', id: 10_000, text: 'deep' }
    const deepen = (batchIndex: number) => {
      tree = { type: 'text', id: 10_000 + batchIndex * 1000, text: 'deep' }
      for (let depth = 1; depth < 900; depth++) {
        tree = { type: 'element', id: 10_000 + batchIndex * 1000 + depth, tagName: 'b', attributes: {}, childNodes: [tree] }
      }
      const parentId = batchIndex === 0 ? 3 : 10_001 + (batchIndex - 1) * 1000
      return at(40 * (batchIndex + 1), { type: 'mutation', adds: [{ parentId, nextId: null, node: tree }] })
    }
    await first.pipeline.receive(batch(1, [at(0, snapshot('a')), odd], 'odd-session'), 'test')
    await first.pipeline.receive(batch(1, [at(0, snapshot('a'))], 'deep-session'), 'test')
    for (let index = 0; index < 20; index++) {
      await first.pipeline.receive(batch(index + 2, [deepen(index)], 'deep-session'), 'test')
    }
    await first.pipeline.receive(batch(1, [at(0, snapshot('fine'))]), 'test')

    const second = openBackend(folder)
    await second.pipeline.recover()
    for (const { pipeline, store } of [first, second]) {
      await pipeline.save()
      expect(await readAll(store)).toHaveLength(1)
    }
  })

  test('survives moves that would put a node inside itself', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const moves = [
      { parentId: 4, nextId: null, node: 4 },
      { parentId: 4, nextId: null, node: 3 },
      { parentId: 4, nextId: null, node: 1 },
      { parentId: 3, nextId: 4, node: 4 },
    ]
    const events = moves.map((move, index) => at(index + 1, { type: 'mutation', adds: [move] }))
    await pipeline.receive(batch(1, [at(0, snapshot('a')), ...events, at(40, setText('b'))]), 'test')
    await pipeline.save()
    expect(textAt(await readAll(store))).toBe('b')
  })

  test('does not keep the journal because one batch is waiting, and does not lose that batch', async () => {
    const folder = await createFolder()
    const first = openBackend(folder)
    await first.pipeline.recover()
    await first.pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    await first.pipeline.receive(batch(3, [at(2, setText('c'))]), 'test')
    for (let round = 0; round < 4; round++) await first.pipeline.save()
    expect(await readdir(join(folder, 'journal'))).toHaveLength(1)

    const second = openBackend(folder)
    await second.pipeline.recover()
    await second.pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')
    await second.pipeline.save()
    expect(textAt(await readAll(second.store))).toBe('c')
  })

  test('does not give up on a session because the disk failed once', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    await pipeline.save(Date.now() + 61_000)
    vi.spyOn(store, 'readEvents').mockRejectedValueOnce(new Error('too many open files'))
    await expect(pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')).rejects.toThrow('too many')
    expect(await pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')).toMatchObject({ status: 'accepted' })
  })

  test('keeps confirmed batches when the disk cannot be read while starting', async () => {
    const folder = await createFolder()
    const first = openBackend(folder)
    await first.pipeline.recover()
    await first.pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    await first.pipeline.save()
    await first.pipeline.receive(batch(2, [at(1, setText('b'))]), 'test')

    const second = openBackend(folder)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const read = vi.spyOn(second.store, 'readEvents').mockRejectedValue(new Error('too many open files'))
    await second.pipeline.recover()
    read.mockRestore()
    vi.mocked(console.error).mockRestore()
    // Before the next save, so this one has to wait for the batch that is still in the journal.
    expect(await second.pipeline.receive(batch(3, [at(2, setText('c'))]), 'test')).toMatchObject({ status: 'accepted' })
    await second.pipeline.save()
    expect((await readAll(second.store)).map(({ timestamp }) => (timestamp - START) / 1000)).toEqual([0, 1, 2])
    expect(second.store.get(SESSION)!.gapCount).toBe(0)
  })

  test('skips every gap that is old enough, and keeps count when a batch is empty', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    for (let index = 1; index <= 20; index++) await pipeline.receive(batch(index * 2 + 1, [at(index, setText(String(index)))]), 'test')
    await pipeline.save(Date.now() + 11_000)
    expect(store.get(SESSION)).toMatchObject({ eventCount: 21, gapCount: 20, lastSequence: 41 })

    await pipeline.receive({ ...batch(42, []), isLeaving: true }, 'test')
    await pipeline.save(Date.now() + 61_000)
    await pipeline.receive(batch(43, [at(90, setText('back'))]), 'test')
    await pipeline.save()
    expect(store.get(SESSION)).toMatchObject({ eventCount: 22, gapCount: 20 })
  })

  test('asks for a batch again when there is no room to let it wait', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const large = 'x'.repeat(5 * 1024 * 1024)
    expect(await pipeline.receive(batch(2, [at(1, setText(large))]), 'test')).toMatchObject({ status: 'accepted' })
    expect(await pipeline.receive(batch(3, [at(2, setText(large))]), 'test')).toEqual({ status: 'busy' })
    await pipeline.receive(batch(1, [at(0, snapshot('a'))]), 'test')
    expect(await pipeline.receive(batch(3, [at(2, setText('c'))]), 'test')).toMatchObject({ status: 'accepted' })
    await pipeline.save()
    expect(store.get(SESSION)).toMatchObject({ eventCount: 3, gapCount: 0 })
  })

  test('is not slowed down by recordings made for that', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const item = (id: number): SerializedChild => ({ type: 'element', id, tagName: 'b', attributes: {}, childNodes: [] })
    const count = 30_000
    const ids = Array.from({ length: count }, (_, index) => 100 + index)
    const many = ids.map((id) => ({ parentId: 4, nextId: null, node: item(id) }))
    const chain = ids.map((id, index) => ({ parentId: index === 0 ? 4 : id - 1, nextId: null, node: item(id) }))
    const attacks: Record<string, EventData[]> = {
      'repeated-removes': [{ type: 'mutation', adds: many }, { type: 'mutation', removes: Array(count).fill(4) }],
      'nested-adds': [{ type: 'mutation', adds: chain }],
      'css-comments': [{ type: 'mutation', styles: [{ id: 4, css: `a${'/**/'.repeat(count)}` }] }, { type: 'rule', id: 4, index: 0, rule: 'b {}' }],
    }
    for (const [name, events] of Object.entries(attacks)) {
      const start = performance.now()
      const timed = events.map((event, index) => at(index + 1, event))
      await pipeline.receive(batch(1, [at(0, snapshot('a')), ...timed], name), 'test')
      expect(performance.now() - start, name).toBeLessThan(1500)
    }
    vi.mocked(console.error).mockRestore()
    await pipeline.save()
    expect(store.get('nested-adds')).toBeUndefined()
  })

  test('keeps counting time when the clock is set back', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const events = [at(100, snapshot('a')), at(5, setText('madrid')), at(15, setText('oslo')), at(25, setText('rome'))]
    await pipeline.receive(batch(1, events), 'test')
    await pipeline.save()
    const { startedAt, endedAt } = store.get(SESSION)!
    expect(endedAt - startedAt).toBe(20_000)
    expect(store.search('madrid', 10)).toMatchObject([{ from: startedAt, to: startedAt + 10_000 }])
  })

  test('does not repeat a large page for a few small events', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const events = Array.from({ length: 50 }, (_, index) => at(31 * (index + 1), { type: 'focus', id: null }))
    await pipeline.receive(batch(1, [at(0, snapshot('words '.repeat(20_000))), ...events]), 'test')
    await pipeline.save()
    expect(store.blocks(SESSION).filter(({ kind }) => kind === 'checkpoint')).toHaveLength(1)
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
        at(7.9, click),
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
    // The error came last, but it matters most.
    expect(store.summary(SESSION)!.problem).toMatchObject({ kind: 'error', label: 'Cannot pay' })
  })
})

describe('problems', () => {
  test('lists each failure once, with everyone who ran into it', async () => {
    const { pipeline, store } = openBackend(await createFolder())
    await pipeline.recover()
    const request = (url: string, status = 500): EventData => ({ type: 'request', method: 'GET', url: `https://shop.test${url}`, status, duration: 5 })
    const error = (message: string): EventData => ({ type: 'error', message })
    const visits: [string, EventData[]][] = [
      ['visitor-one', [error('Item 12 is gone'), error('Item 12 is gone')]],
      ['visitor-two', [error('Item 7 is gone'), request('/v2/orders/81?page=1')]],
      ['visitor-three', [request('/v2/orders/9'), { type: 'console', level: 'error', text: 'Order failed' }]],
      ['visitor-four', [request('/v1/orders/9'), request('/v2/orders/9', 404)]],
      ['visitor-five', [error('Item 3 is gone')]],
    ]
    for (const [index, [id, events]] of visits.entries()) {
      const apart = events.map((event, position) => at(index * 100 + 10 + position * (event.type === 'console' ? 1 : 10), event))
      await pipeline.receive(batch(1, [at(index * 100, snapshot('a')), ...apart], id), 'test')
    }
    await pipeline.save()

    const found = groupProblems(store.problems(100)).map(({ label, occurrences }) => [
      label,
      occurrences.map(({ sessionId, at, startedAt }) => `${sessionId} ${(at - startedAt) / 1000}`),
    ])
    expect(found).toEqual([
      ['Item 3 is gone', ['visitor-five 10', 'visitor-two 10', 'visitor-one 10']],
      ['GET /v2/orders/9 500', ['visitor-three 10', 'visitor-two 20']],
      ['GET /v2/orders/9 404', ['visitor-four 20']],
      ['GET /v1/orders/9 500', ['visitor-four 10']],
    ])
  })
})

describe('deleting', () => {
  test('leaves nothing readable, and refuses the session from then on', async () => {
    const folder = await createFolder()
    const { pipeline, store } = openBackend(folder)
    await pipeline.recover()
    await pipeline.receive(batch(1, [at(0, snapshot('zanzibar')), at(5, setText('madagascar')), at(7, setText('lisbon'))]), 'test')
    await pipeline.receive(batch(1, [at(0, snapshot('reykjavik')), at(5, setText('lisbon'))], 'session-0002'), 'test')
    await pipeline.save()
    expect(await readFiles(folder)).toContain('zanzibar')

    await pipeline.receive(batch(2, [at(9, setText('zanzibar again'))]), 'test')
    await pipeline.delete(SESSION)
    const files = await readFiles(folder)
    expect(files).not.toMatch(/zanzibar|madagascar/)
    expect(files).toContain('reykjavik')
    expect(await pipeline.receive(batch(3, [at(10, setText('late'))]), 'test')).toEqual({ status: 'refused' })
    expect(await readAll(store, 'session-0002')).toHaveLength(2)
    // Both sessions showed this text, and only one of them is gone.
    expect(store.search('lisbon', 10).map(({ sessionId }) => sessionId)).toEqual(['session-0002'])
  })
})
