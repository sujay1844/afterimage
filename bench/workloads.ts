import { createRandom } from '../tests/random.ts'

const ROWS = 1000
const app = () => document.querySelector('#app')!

function createRow(index: number): HTMLElement {
  const row = document.createElement('div')
  row.className = 'row'
  row.innerHTML = `<b class="name">Item ${index}</b><span>In stock</span><i>${index * 3} views</i><a href="/item/${index}">Open</a>`
  return row
}

/** A page of about 9,000 nodes. */
export function fillPage(rows = ROWS): void {
  for (let index = 0; index < rows; index++) app().append(createRow(index))
}

const pick = (selector: string) => [...document.querySelectorAll(selector)]

export const workloads = {
  'Add 1,000 rows': () => fillPage(),
  'Shuffle 1,000 rows': () => {
    const random = createRandom(7)
    for (const row of pick('.row')) app().insertBefore(row, app().children[random(ROWS)]!)
  },
  'Change 3,000 texts': () => {
    for (const node of pick('.row > :not(a)')) node.firstChild!.nodeValue += ' new'
  },
  'Toggle 1,000 classes, twice': () => {
    for (const row of [...pick('.row'), ...pick('.row')]) row.classList.toggle('on')
  },
  'Replace all rows': () => {
    app().replaceChildren(...Array.from({ length: ROWS }, (_, index) => createRow(index + ROWS)))
  },
} satisfies Record<string, () => void>

export type WorkloadName = keyof typeof workloads

/** One second of a made-up session: a few numbers change, and now and then a row comes or goes. */
export function tick(second: number, random: (max: number) => number): void {
  const rows = app().children
  for (let change = 0; change < 10; change++) {
    rows[random(rows.length)]!.querySelector('i')!.firstChild!.nodeValue = `${second * 10 + change} views`
  }
  rows[random(rows.length)]!.classList.toggle('on')
  if (second % 3 === 0) app().insertBefore(createRow(10_000 + second), rows[random(rows.length)]!)
  if (second % 4 === 0) rows[random(rows.length)]!.remove()
}
