import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { createHttpServer } from '../../src/server/http.ts'
import { createFolder, openBackend } from '../server/helpers.ts'

const root = resolve(import.meta.dirname, '../..')
let browser: Browser
let context: BrowserContext
let server: Server
let backend: ReturnType<typeof openBackend>
let timer: NodeJS.Timeout
let base = ''

beforeAll(async () => {
  browser = await chromium.launch({ channel: 'chrome' })
})
afterAll(() => browser.close())

beforeEach(async () => {
  backend = openBackend(await createFolder())
  await backend.pipeline.recover()
  await listen(0)
  timer = setInterval(() => backend.pipeline.save(), 300)
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
})
afterEach(async () => {
  await context.close()
  clearInterval(timer)
  await backend.pipeline.save()
  server.closeAllConnections()
  server.close()
})

async function listen(port: number) {
  server = createHttpServer({
    ...backend,
    writeKey: 'key',
    allowedHosts: ['localhost'],
    folders: { '/': `${root}/dist/dashboard`, '/site': `${root}/tests/e2e/site`, '/recorder': `${root}/dist/recorder` },
  })
  server.listen(port, 'localhost')
  await once(server, 'listening')
  base = `http://localhost:${(server.address() as AddressInfo).port}`
}

async function visit(path = '/site/index.html'): Promise<Page> {
  const page = await context.newPage()
  await page.goto(base + path)
  return page
}

/** Playwright normally skips the events a page gets when it is closed. */
const closeLikeAUser = (page: Page) =>
  Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })])

const sessionOf = (page: Page) => page.evaluate(() => (window as never as { client: { sessionId: string } }).client.sessionId)
const add = (page: Page) => page.getByRole('button', { name: 'Add to basket' }).click()
const screen = (page: Page) => page.locator('.screen').frameLocator('iframe').first()

test('keeps one session across pages, and loses nothing when a page closes', async () => {
  const page = await visit()
  const id = await sessionOf(page)
  await add(page)
  // Text that is gone sooner than anyone could read it is not searchable.
  await page.waitForTimeout(150)
  await page.getByRole('link').click()
  await page.waitForURL('**/index.html?page=2')
  expect(await sessionOf(page)).toBe(id)
  await add(page)
  await add(page)
  await closeLikeAUser(page)

  await expect.poll(() => backend.store.search('teapot', 10).length, { timeout: 8000 }).toBe(3)
  const urls = backend.store.markers(id).filter(({ kind }) => kind === 'navigate')
  expect(urls.map(({ label }) => label)).toEqual(['/site/index.html', '/site/index.html?page=2'])
  expect(backend.store.get(id)).toMatchObject({ gapCount: 0, pageCount: 2 })
  const stored = backend.store.blocks(id).filter(({ kind }) => kind === 'events')
  const events = await Promise.all(stored.map((block) => backend.store.readEvents(id, block)))
  expect(events.flat().filter(({ type }) => type === 'click')).toHaveLength(4)
  expect(await backend.pipeline.isLive(id)).toBe(false)
})

test('gives a duplicated tab a session of its own', async () => {
  const page = await visit()
  const [copy] = await Promise.all([context.waitForEvent('page'), page.evaluate(() => void window.open(location.href))])
  await copy.waitForLoadState()
  expect(await sessionOf(copy)).not.toBe(await sessionOf(page))
})

test('catches up after the server was away', async () => {
  const page = await visit()
  const id = await sessionOf(page)
  await add(page)
  await expect.poll(() => backend.store.search('teapot', 10).length, { timeout: 8000 }).toBe(1)
  const { port } = server.address() as AddressInfo
  server.closeAllConnections()
  server.close()
  await add(page)
  await add(page)
  await page.waitForTimeout(3000)
  await listen(port)

  await expect.poll(() => backend.store.search('teapot', 10).length, { timeout: 15_000 }).toBe(3)
  expect(backend.store.get(id)!.gapCount).toBe(0)
  const requests = backend.store.markers(id).filter(({ kind }) => kind === 'request')
  expect(requests).toEqual([])
})

test('never sends what was typed', async () => {
  const page = await visit()
  await page.getByLabel('Card holder').fill('Zanzibar')
  await add(page)
  const bodies: string[] = []
  await page.route('**/ingest*', (route) => {
    bodies.push(route.request().postDataBuffer()!.toString('latin1'))
    return route.continue()
  })
  const [request] = await Promise.all([page.waitForRequest('**/ingest*'), page.getByLabel('Card holder').fill('Madagascar')])
  expect(request.headers()['content-encoding']).toBe('gzip')
  await expect.poll(() => backend.store.search('teapot', 10).length, { timeout: 8000 }).toBe(1)
  expect(backend.store.search('zanzibar', 10)).toEqual([])
  expect(backend.store.search('madagascar', 10)).toEqual([])
})

test('replays a session in the dashboard, and jumps from a search result to the moment', async () => {
  const page = await visit()
  const id = await sessionOf(page)
  await add(page)
  await page.waitForTimeout(700)
  await add(page)
  await closeLikeAUser(page)
  await expect.poll(() => backend.store.search('teapot', 10).length, { timeout: 8000 }).toBe(2)

  const dashboard = await visit('/')
  await dashboard.getByRole('searchbox').fill('teapot number 1')
  await dashboard.keyboard.press('Enter')
  await dashboard.getByRole('link', { name: 'Teapot number 1' }).click()
  await expect.poll(() => dashboard.url()).toContain(`/sessions/${id}?t=`)
  await expect.poll(() => screen(dashboard).locator('li').allTextContents()).toEqual(['Teapot number 1'])
  expect(await dashboard.getByRole('button', { name: 'Play' }).isVisible()).toBe(true)
  await dashboard.getByRole('slider').press('End')
  await expect.poll(() => screen(dashboard).locator('li').count()).toBe(2)
})

test('shows a visit while it happens', async () => {
  const page = await visit()
  const id = await sessionOf(page)
  await add(page)
  await expect.poll(() => backend.store.get(id)?.eventCount ?? 0, { timeout: 8000 }).toBeGreaterThan(0)
  const dashboard = await visit(`/sessions/${id}`)
  await dashboard.getByRole('button', { name: 'Watch live' }).click()
  await screen(dashboard).locator('li').first().waitFor()

  await page.bringToFront()
  await add(page)
  await page.waitForTimeout(2500)
  await add(page)
  const start = Date.now()
  await screen(dashboard).getByText('Teapot number 3').waitFor({ state: 'attached' })
  expect(Date.now() - start).toBeLessThan(2000)
})

test('lists a problem once for everyone who had it, and previews other moments of a session', async () => {
  const visitors = await Promise.all([visit(), visit()])
  const ids = await Promise.all(visitors.map(sessionOf))
  for (const page of visitors) {
    await add(page)
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'Pay now' }).click()
  }
  for (const id of ids) await expect.poll(() => backend.store.summary(id)?.problem?.kind, { timeout: 8000 }).toBe('error')
  await Promise.all(visitors.map(closeLikeAUser))

  const dashboard = await visit('/')
  await dashboard.getByRole('link', { name: 'Problems' }).click()
  await dashboard.getByRole('heading', { name: /No payment provider.*2 visitors/ }).waitFor()
  expect(await dashboard.locator('.hit').count()).toBe(new Set(ids).size)
  await dashboard.locator('.hit').first().click()
  await dashboard.getByRole('button', { name: 'Pause' }).click()

  const box = (await dashboard.getByRole('slider').boundingBox())!
  const picture = dashboard.locator('.picture').frameLocator('iframe').last()
  await dashboard.mouse.move(box.x + box.width - 2, box.y + 5)
  await picture.getByText('Teapot number 1').waitFor()
  await dashboard.mouse.move(box.x + 1, box.y + 5)
  await picture.getByText('Teapot number 1').waitFor({ state: 'detached' })
  await dashboard.mouse.move(box.x, 5)
  expect(await dashboard.locator('.picture').count()).toBe(0)
  await dashboard.getByRole('link', { name: 'Back' }).click()
  await dashboard.getByRole('heading', { name: 'Problems' }).waitFor()
})

test('exports a test that fails while the bug is there, and passes once it is fixed', async () => {
  const page = await visit()
  const id = await sessionOf(page)
  await page.getByLabel('Card holder').pressSequentially('Mira')
  await add(page)
  await page.getByRole('button', { name: 'Pay now' }).click()
  await expect.poll(() => backend.store.summary(id)?.problem?.kind, { timeout: 8000 }).toBe('error')
  const code = await (await fetch(`${base}/api/sessions/${id}/test`)).text()

  const run = async (test: string) => {
    // Inside the project, so that the test finds its dependencies.
    const folder = await mkdtemp(join(root, 'dist/exported-'))
    await writeFile(join(folder, 'exported.spec.ts'), test)
    await writeFile(join(folder, 'playwright.config.ts'), `export default { use: { channel: 'chrome' }, workers: 1 }`)
    const child = spawn('npx', ['playwright', 'test', '--config', folder, '--reporter', 'line'], { cwd: root })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const [exitCode] = await once(child, 'exit')
    await rm(folder, { recursive: true })
    return { exitCode, output }
  }
  const [broken, fixed] = await Promise.all([run(code), run(code.replace('/site/index.html', '/site/index.html?fixed'))])
  expect(broken.output).toContain('No payment provider')
  expect(broken.exitCode).toBe(1)
  expect(fixed).toMatchObject({ exitCode: 0 })
})
