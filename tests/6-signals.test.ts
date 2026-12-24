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

test('survives a listener that logs while handling an event', () => {
  const { source, events } = mirrorPage('<!DOCTYPE html>', { signals: true })
  source.defaultView!.console.log({ toJSON: () => source.defaultView!.console.log('again') })

  expect(events.filter(({ type }) => type === 'console').length).toBeLessThan(3)
})
