import type { Locator } from './locator.ts'
import type { Step } from './steps.ts'

const MASK = '•'

/** Fields that accept only one format. */
const EXAMPLES: Record<string, string> = {
  date: '2030-01-15',
  time: '12:00',
  'datetime-local': '2030-01-15T12:00',
  month: '2030-01',
  week: '2030-W03',
  color: '#336699',
  range: '50',
}

export type TestOptions = { title: string; source: string }

/** Writes a Playwright test that does what the user did, and fails for as long as the page breaks the way it did. */
export function toPlaywrightTest(steps: Step[], { title, source }: TestOptions): string {
  const failure = steps.findIndex((step) => describeProblem(step) !== null)
  // Whatever the user did next was a reaction to the failure, and makes no sense once it is fixed.
  const used = failure === -1 ? steps : steps.slice(0, failure + 1)
  const hasMasked = used.some((step) => step.kind === 'fill' && step.value.includes(MASK))
  const lines = used.flatMap((step, index) => writeStep(step, used.slice(0, index)))
  return `import { expect, test } from '@playwright/test'

// Generated from ${source}
${failure === -1 ? '' : `// What went wrong there: ${describeProblem(steps[failure]!)}\n`}${
    hasMasked ? '// What the user typed was not recorded, so the values below are made up.\n' : ''
  }test(${quote(title)}, async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', ({ message }) => problems.push(message))
  page.on('response', (response) => {
    if (response.status() >= 500) problems.push(\`\${response.status()} \${response.url()}\`)
  })
  page.on('dialog', (dialog) => dialog.accept())

${lines.map((line) => `  ${line}`).join('\n')}

  // Errors can take a moment to show up.
  await page.waitForLoadState('networkidle')
  expect(problems).toEqual([])
})
`
}

function writeStep(step: Step, before: Step[]): string[] {
  switch (step.kind) {
    case 'navigate':
      return writeNavigation(step, before)
    case 'click':
      return [`await ${writeLocator(step.target)}.click()`]
    case 'fill':
      return [`await ${writeLocator(step.target)}.fill(${quote(step.value.includes(MASK) ? makeUp(step) : step.value)})`]
    case 'check':
      return [`await ${writeLocator(step.target)}.setChecked(${step.isChecked === true})`]
    case 'select':
      return [`await ${writeLocator(step.target)}.selectOption(${writeOptions(step.options)})`]
    case 'upload':
      return [`await ${writeLocator(step.target)}.setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })`]
    case 'press':
      return [`await ${writeLocator(step.target)}.press(${quote(step.key)})`]
    default:
      return []
  }
}

function writeOptions(options: string[]): string {
  return options.length === 1 ? quote(options[0]!) : `[${options.map(quote).join(', ')}]`
}

function writeNavigation({ url, back = 0 }: Extract<Step, { kind: 'navigate' }>, before: Step[]): string[] {
  const visits = before.filter((step) => step.kind === 'navigate')
  if (visits.length === 0) return [`await page.goto(${quote(url)})`]
  if (visits.at(-1)!.url === url) return []
  const { pathname, search } = new URL(url)
  // Values that were removed for privacy cannot be compared.
  const [address] = (search.includes('=redacted') ? pathname : pathname + search).split(/(?<=\/)redacted(?=\/|$)/)
  const goBack = Array.from({ length: back }, () => 'await page.goBack()')
  return [...goBack, `await expect(page).toHaveURL((url) => (url.pathname + url.search).startsWith(${quote(address!)}))`]
}

export function writeLocator({ frames, index, ...query }: Locator): string {
  const base = ['page', ...frames.map((selector) => `frameLocator(${quote(selector)})`)].join('.')
  const nth = index === undefined ? '' : `.nth(${index})`
  return `${base}.${writeQuery(query)}${nth}`
}

function writeQuery(query: Omit<Locator, 'frames' | 'index'>): string {
  const { by, value, role, name } = query as { by: Locator['by']; value: string; role: string; name: string }
  switch (by) {
    case 'role':
      return `getByRole(${quote(role)}, { name: ${quote(name)}, exact: true })`
    case 'testId':
      return `getByTestId(${quote(value)})`
    case 'label':
      return `getByLabel(${quote(value)}, { exact: true })`
    case 'placeholder':
      return `getByPlaceholder(${quote(value)}, { exact: true })`
    case 'css':
      return `locator(${quote(value)})`
  }
}

/** Something a form is likely to accept. */
function makeUp({ inputType, label, value }: Extract<Step, { kind: 'fill' }>): string {
  const [type] = inputType.split(' ')
  if (type! in EXAMPLES) return EXAMPLES[type!]!
  const hints = `${inputType} ${label}`.toLowerCase()
  if (/e-?mail/.test(hints)) return 'test@example.com'
  if (/cc-number|card number/.test(hints)) return '4242424242424242'
  if (/cc-exp|expir/.test(hints)) return '12/34'
  if (/cc-csc|cvc|cvv|security code/.test(hints)) return '123'
  if (/tel|phone/.test(hints)) return '5550100'
  if (/number|quantity|zip|postal/.test(hints)) return '1'.repeat(Math.min(value.length, 5))
  if (/password/.test(hints)) return 'correct-horse-9'
  if (/name/.test(hints)) return 'Test User'
  return 'test'
}

function describeProblem(step: Step): string | null {
  if (step.kind === 'error') return oneLine(step.message)
  if (step.kind !== 'request' || step.status < 500) return null
  return oneLine(`${step.method} ${step.url} ${step.status}`)
}

/** Text from a recording must not be able to leave its comment. */
function oneLine(text: string): string {
  return text.replace(/[\r\n\u2028\u2029]+/g, ' ').slice(0, 200)
}

function quote(text: string): string {
  const escaped = JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")
  return `'${escaped.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}'`
}
