import { expect, test } from 'vitest'
import type { EventData } from '../src/shared/types.ts'
import { mirrorPage, wait } from './helpers.ts'

test('records console output, errors, requests and navigation', async () => {
  const { source, events, stop } = mirrorPage('<!DOCTYPE html><title>Shop</title>', { signals: true })
  const view = source.defaultView!
  const { fetch } = view
  const url = new URL('./fixtures/linked.css', import.meta.url).href
  const circular: Record<string, unknown> = { name: 'loop' }
  circular.self = circular
  view.console.warn('low stock', { left: 2 }, circular)
  view.dispatchEvent(new ErrorEvent('error', { message: 'Cannot pay', error: new Error('Cannot pay') }))
  await view.fetch(`${url}?token=abc`)
  await view.fetch('http://localhost:1/').catch(() => {})
  await new Promise((resolve) => {
    const request = new view.XMLHttpRequest()
    request.open('GET', url)
    request.onloadend = resolve
    request.send()
  })
  await wait()
  const ofType = (type: EventData['type']) => events.filter((event) => event.type === type)

  expect(ofType('console')).toMatchObject([{ level: 'warn', text: expect.stringMatching(/^low stock \{"left":2\} .*loop/) }])
  expect(ofType('error')).toMatchObject([{ message: 'Cannot pay', stack: expect.any(String) }])
  expect(ofType('request')).toMatchObject([
    { method: 'GET', url: expect.stringContaining('token=redacted'), status: 200 },
    { status: 0 },
    { status: 200 },
  ])
  expect(ofType('navigate')).toMatchObject([{ title: 'Shop' }])

  stop()
  expect(view.fetch).not.toBe(fetch)
})

test('never lets a logged object throw into the page, and stays short', () => {
  const { source, events } = mirrorPage('<!DOCTYPE html><title>Mine</title><p>hi</p>', { signals: true })
  const { console } = source.defaultView!
  const proxy = Proxy.revocable({}, {})
  proxy.revoke()
  const large = Array.from({ length: 1000 }, () => Array.from({ length: 1000 }, () => 'x'))
  const objects = [{ get x() { throw new Error('no') } }, { message: Object.create(null) }, proxy.proxy, source.querySelector('p'), large]
  for (const object of objects) console.log(object)

  const texts = events.filter((event) => event.type === 'console').map(({ text }) => text)
  expect(texts.slice(0, 4)).toEqual(['[object]', '[object]', '[object]', '<p>'])
  expect(texts).toHaveLength(5)
  expect(texts[4]!.length).toBeLessThan(1500)
})

test('reports each request once, and none that the page gave up on', async () => {
  const { source, events } = mirrorPage('<!DOCTYPE html>', { signals: true })
  const view = source.defaultView!
  const url = new URL('./fixtures/linked.css', import.meta.url).href
  const request = new view.XMLHttpRequest()
  for (let round = 0; round < 3; round++) {
    request.open('GET', `${url}?round=${round}`)
    await new Promise((resolve) => {
      request.onloadend = resolve
      request.send()
    })
  }
  const controller = new AbortController()
  const aborted = view.fetch(`${url}?aborted=1`, { signal: controller.signal })
  controller.abort()
  await aborted.catch(() => {})
  await wait()

  const urls = events.filter((event) => event.type === 'request').map(({ url }) => url.split('?')[1])
  expect(urls).toEqual(['round=0', 'round=1', 'round=2'])
})

test('survives a listener that logs while handling an event', () => {
  const { source, events } = mirrorPage('<!DOCTYPE html>', { signals: true })
  source.defaultView!.console.log({ toJSON: () => source.defaultView!.console.log('again') })

  expect(events.filter(({ type }) => type === 'console').length).toBeLessThan(3)
})
