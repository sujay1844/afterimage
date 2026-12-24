import { writeFile } from 'node:fs/promises'
import { arch, cpus, platform } from 'node:os'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import type { Benchmarks, Recorder } from './page.ts'
import type { WorkloadName } from './workloads.ts'

const ROUNDS = 9
const root = import.meta.dirname
const outDir = resolve(root, '../dist/bench')
const RECORDERS: Recorder[] = ['none', 'ours', 'rrweb']
const WORKLOADS: WorkloadName[] = [
  'Add 1,000 rows',
  'Shuffle 1,000 rows',
  'Change 3,000 texts',
  'Toggle 1,000 classes, twice',
  'Replace all rows',
]

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} ms`
const kb = (bytes: number) => `${(bytes / 1024).toFixed(bytes < 102_400 ? 1 : 0)} KB`

async function bundleSize(entry: string): Promise<{ raw: number; compressed: number }> {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    root,
    build: { write: false, lib: { entry, formats: ['iife'], name: 'Recorder', fileName: () => 'entry.js' } },
  })
  const [{ output }] = result as unknown as [{ output: { code?: string }[] }]
  const bundled = output.map((chunk) => chunk.code ?? '').join('')
  return { raw: bundled.length, compressed: gzipSync(bundled).length }
}

await build({
  configFile: false,
  logLevel: 'error',
  root,
  build: { outDir, emptyOutDir: true, rollupOptions: { input: resolve(root, 'page.html') } },
})
const server = await preview({ configFile: false, root, build: { outDir }, preview: { port: 4611, host: '127.0.0.1' } })
const browser = await chromium.launch({ channel: 'chrome' })

/** Runs a benchmark in a page of its own, so that runs cannot influence each other. */
async function run<Result>(name: keyof Benchmarks, ...args: string[]): Promise<Result> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto('http://127.0.0.1:4611/page.html')
  const result = await page.evaluate(
    ([name, args]) => (window as never as { benchmarks: Record<string, (...args: unknown[]) => unknown> }).benchmarks[name]!(...args),
    [name, args] as const,
  )
  await page.close()
  return result as Result
}

type Sample = { time: number; bytes: number; compressed: number }

type Seeks = { times: number[]; compressed: number }

/** Takes turns, so that a slow moment of the machine hits everyone. */
async function compare(measure: (recorder: Recorder) => Promise<Sample>) {
  const samples: Record<Recorder, Sample[]> = { none: [], ours: [], rrweb: [] }
  for (let round = 0; round < ROUNDS; round++) {
    for (const recorder of RECORDERS) samples[recorder].push(await measure(recorder))
  }
  const base = median(samples.none.map(({ time }) => time))
  const summarize = (recorder: Recorder) => ({
    time: Math.max(median(samples[recorder].map(({ time }) => time)) - base, 0),
    bytes: samples[recorder][0]!.bytes,
    compressed: samples[recorder][0]!.compressed,
  })
  return { base, ours: summarize('ours'), rrweb: summarize('rrweb') }
}

const lines: string[] = []
const table = (head: string[], rows: string[][]) =>
  lines.push(`| ${head.join(' | ')} |`, `|${head.map((_, index) => (index ? '---:' : '---')).join('|')}|`, ...rows.map((row) => `| ${row.join(' | ')} |`), '')

const [ours, theirs] = await Promise.all([
  bundleSize('entry-ours.ts'),
  bundleSize('entry-rrweb.ts'),
])
lines.push('### Recorder size', '')
table(['', 'This project', 'rrweb'], [
  ['Minified', kb(ours.raw), kb(theirs.raw)],
  ['Gzipped', kb(ours.compressed), kb(theirs.compressed)],
])

const snapshots = await compare((recorder) => run<Sample>('snapshot', recorder))
const changes = []
for (const name of WORKLOADS) changes.push({ name, ...(await compare((recorder) => run<Sample>('workload', recorder, name))) })
lines.push('### Time taken from the page', '')
table(['', 'Without recording', 'This project adds', 'rrweb adds'], [
  ['First snapshot of 9,000 nodes', '', ms(snapshots.ours.time), ms(snapshots.rrweb.time)],
  ...changes.map(({ name, base, ours, rrweb }) => [name, ms(base), ms(ours.time), ms(rrweb.time)]),
])
lines.push('### Data sent, gzipped', '')
table(['', 'This project', 'rrweb'], [
  ['First snapshot of 9,000 nodes', kb(snapshots.ours.compressed), kb(snapshots.rrweb.compressed)],
  ...changes.map(({ name, ours, rrweb }) => [name, kb(ours.compressed), kb(rrweb.compressed)]),
])

const players = ['ours', 'rrweb', 'rrweb with checkpoints'] as const
const seeks = []
for (const player of players) {
  const rounds: Seeks[] = []
  for (let round = 0; round < 3; round++) rounds.push(await run<Seeks>('seek', player))
  const times = rounds.flatMap(({ times }) => times)
  seeks.push({ player, median: median(times), worst: Math.max(...times), size: rounds[0]!.compressed })
}
lines.push('### Jumping around in a ten-minute session', '')
table(['', 'Typical jump', 'Slowest jump', 'Sent by the browser, gzipped'], seeks.map(({ player, median, worst, size }) => [
  player === 'ours' ? 'This project' : player,
  ms(median),
  ms(worst),
  kb(size),
]))

const version = browser.version()
await browser.close()
await server.close()
const machine = `${cpus()[0]!.model}, ${platform()} ${arch()}, Chrome ${version}`
const report = `${lines.join('\n')}\nMeasured with \`pnpm bench\` on ${machine}, against rrweb 2.4.2. Times are medians of ${ROUNDS} runs.\n`
await writeFile(resolve(root, 'results.md'), report)
console.log(report)
