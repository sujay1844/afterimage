import { MAX_DEPTH } from '../../engine/page.ts'
import type { Batch } from '../../shared/protocol.ts'
import type { EventData } from '../../shared/types.ts'

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/
const MAX_USER_LENGTH = 200
/** The last date that JavaScript can represent. */
export const MAX_TIME = 8.64e15

type Check = (value: unknown) => boolean

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber: Check = (value) => Number.isFinite(value)
const isId: Check = (value) => Number.isSafeInteger(value)
const isTime: Check = (value) => isNumber(value) && (value as number) > 0 && (value as number) <= MAX_TIME
const isSize: Check = (value) => isNumber(value) && (value as number) >= 0 && (value as number) <= 100_000
const isString: Check = (value) => typeof value === 'string'
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check)
const mapOf = (check: Check): Check => (value) => isObject(value) && Object.values(value).every(check)
const optional = (check: Check): Check => (value) => value === undefined || check(value)
const nullable = (check: Check): Check => (value) => value === null || check(value)
const shape = (checks: Record<string, Check>): Check => (value) =>
  isObject(value) && Object.entries(checks).every(([name, check]) => check(value[name]))

const isTrueOrMissing = optional((value) => value === true)
const isFlag: Check = (value) => typeof value === 'boolean'
const isState = shape({
  value: optional(isString),
  checked: optional(isFlag),
  selected: optional(isFlag),
  layer: optional((value) => value === null || value === 'modal' || value === 'popover'),
})
const isSheet = shape({ id: isId, css: isString })
const isOffset: Check = (value) => Array.isArray(value) && value.length === 2 && value.every(isNumber)

const NODE_CHECKS: Record<string, Check> = {
  text: shape({ id: isId, text: isString }),
  comment: shape({ id: isId, text: isString }),
  doctype: shape({ id: isId, name: isString, publicId: isString, systemId: isString }),
  element: shape({
    id: isId,
    tagName: isString,
    attributes: mapOf(isString),
    childNodes: Array.isArray,
    state: optional(isState),
    css: optional(isString),
    root: optional(isObject),
  }),
  document: shape({ id: isId, childNodes: Array.isArray, adopted: optional(listOf(isId)) }),
  shadow: shape({ id: isId, childNodes: Array.isArray, adopted: optional(listOf(isId)) }),
}

const isRootType = (type: unknown) => type === 'document' || type === 'shadow'

/** Checks a tree without recursion, so that a deeply nested one cannot exhaust the stack here. */
function isTree(top: unknown, isTopRoot: boolean): boolean {
  const waiting = [{ node: top, depth: 0, isRoot: isTopRoot }]
  while (waiting.length > 0) {
    const { node, depth, isRoot } = waiting.pop()!
    if (!isObject(node) || depth > MAX_DEPTH || !Object.hasOwn(NODE_CHECKS, String(node.type))) return false
    if (isRoot !== isRootType(node.type) || !NODE_CHECKS[String(node.type)]!(node)) return false
    for (const child of (node.childNodes as unknown[] | undefined) ?? []) {
      waiting.push({ node: child, depth: depth + 1, isRoot: false })
    }
    if (node.root) waiting.push({ node: node.root, depth: depth + 1, isRoot: true })
  }
  return true
}

const EVENT_CHECKS: Record<EventData['type'], Check> = {
  snapshot: shape({
    document: (value) => isObject(value) && value.type === 'document' && isTree(value, true),
    sheets: listOf(isSheet),
    width: isSize,
    height: isSize,
    scroll: mapOf(isOffset),
    focus: optional(isId),
    pointer: optional(isOffset),
  }),
  mutation: shape({
    sheets: optional(listOf(isSheet)),
    removes: optional(listOf(isId)),
    adds: optional(
      listOf(
        shape({
          parentId: isId,
          nextId: nullable(isId),
          node: (value) => isId(value) || isTree(value, false),
        }),
      ),
    ),
    roots: optional(listOf(shape({ hostId: isId, root: (value) => isTree(value, true) }))),
    attributes: optional(listOf(shape({ id: isId, values: mapOf(nullable(isString)) }))),
    texts: optional(listOf(shape({ id: isId, text: isString }))),
    styles: optional(listOf(isSheet)),
    adopted: optional(listOf(shape({ rootId: isId, sheetIds: listOf(isId) }))),
  }),
  input: shape({ id: isId, state: isState, byUser: isTrueOrMissing }),
  rule: shape({ id: isId, index: isNumber, rule: nullable(isString) }),
  scroll: shape({ id: isId, x: isNumber, y: isNumber }),
  resize: shape({ width: isSize, height: isSize }),
  mouse: shape({ points: listOf((value) => Array.isArray(value) && value.length === 3 && value.every(isNumber)) }),
  click: shape({ id: isId, x: isNumber, y: isNumber, byPage: isTrueOrMissing }),
  focus: shape({ id: nullable(isId) }),
  key: shape({ id: isId, key: isString }),
  navigate: shape({ url: isString, title: isString, back: optional((value) => isId(value) && (value as number) > 0 && (value as number) < 50) }),
  console: shape({ level: isString, text: isString }),
  error: shape({ message: isString, stack: optional(isString) }),
  request: shape({ method: isString, url: isString, status: isNumber, duration: isNumber }),
}

const isEvent: Check = (value) =>
  isObject(value) &&
  isTime(value.timestamp) &&
  Object.hasOwn(EVENT_CHECKS, String(value.type)) &&
  EVENT_CHECKS[value.type as EventData['type']](value)

/** Anyone can send us data, so everything the rest of the server relies on is checked here. */
export function isBatch(value: unknown): value is Batch {
  return (
    isObject(value) &&
    typeof value.sessionId === 'string' &&
    SESSION_ID.test(value.sessionId) &&
    Number.isSafeInteger(value.sequence) &&
    (value.sequence as number) > 0 &&
    optional((user) => typeof user === 'string' && user.length <= MAX_USER_LENGTH)(value.user) &&
    isTrueOrMissing(value.isLeaving) &&
    listOf(isEvent)(value.events)
  )
}
