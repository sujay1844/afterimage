import { afterEach } from 'vitest'
import { applyEvent } from '../src/apply'
import { Mirror } from '../src/mirror'
import { rebuild } from '../src/rebuild'
import { record } from '../src/record'
import { snapshot } from '../src/snapshot'
import type { RecordedEvent, SerializedDocument, SerializedElement, SerializedNode } from '../src/types'

const frames: HTMLIFrameElement[] = []
const recordings: (() => void)[] = []

afterEach(() => {
  recordings.splice(0).forEach((stop) => stop())
  frames.splice(0).forEach((frame) => frame.remove())
})

export function openPage(html = ''): Document {
  const frame = document.createElement('iframe')
  frame.width = '800'
  frame.height = '600'
  document.body.append(frame)
  frames.push(frame)

  const page = frame.contentDocument!
  if (!html) return page
  page.open()
  page.write(html)
  page.close()
  return page
}

export function replay(source: Document) {
  const sourceMirror = new Mirror()
  const overTheWire = JSON.stringify(snapshot(source, sourceMirror))

  const target = openPage()
  const targetMirror = new Mirror()
  rebuild(JSON.parse(overTheWire) as SerializedDocument, target, targetMirror)
  return { target, sourceMirror, targetMirror }
}

/** Records a page and applies every event to a second page as soon as it arrives. */
export function mirrorPage(page: string | Document) {
  const source = typeof page === 'string' ? openPage(page) : page
  const target = openPage()
  const mirror = new Mirror()
  const events: RecordedEvent[] = []
  const stop = record(source, (event) => {
    const received = JSON.parse(JSON.stringify(event)) as RecordedEvent
    events.push(received)
    applyEvent(received, target, mirror)
  })
  recordings.push(stop)
  return { source, target, events, stop }
}

export const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** Lists every node in order. Unlike outerHTML, this shows where one text node ends and the next begins. */
export function outline(root: Node, depth = 0): string[] {
  const attributes = 'attributes' in root ? [...(root as Element).attributes] : []
  const label = [root.nodeName, root.nodeValue, ...attributes.map(({ name, value }) => `${name}=${value}`).sort()]
  return [`${depth} ${label.join(' ')}`, ...[...root.childNodes].flatMap((child) => outline(child, depth + 1))]
}

export function flatten(node: SerializedNode): SerializedNode[] {
  if (!('childNodes' in node)) return [node]
  return [node, ...node.childNodes.flatMap(flatten)]
}

export function findElement(root: SerializedNode, tagName: string): SerializedElement {
  const match = flatten(root).find((node) => node.type === 'element' && node.tagName === tagName)
  if (match?.type !== 'element') throw new Error(`No <${tagName}> in the snapshot`)
  return match
}

export function allNodes(root: Node): Node[] {
  return [root, ...[...root.childNodes].flatMap(allNodes)]
}
