import { randomInt } from 'node:crypto'
import { type Handler, readJson, sendJson } from './http.ts'

type Order = { items?: { quantity?: number }[]; fixed?: boolean }

/** The demo shop's payment endpoint. Large orders fail, so that there is something to investigate. */
export const pay: Handler = async (request, response) => {
  const { items = [], fixed } = (await readJson(request)) as Order
  const count = items.reduce((sum, { quantity = 1 }) => sum + quantity, 0)
  if (count >= 4 && !fixed) return sendJson(response, { error: 'Warehouse did not answer' }, 500)
  sendJson(response, { orderId: `A-${randomInt(10_000, 99_999)}` })
}
