import { afterEach } from 'vitest'
import { applyEvent } from '../src/replayer/apply.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import { record, type RecordOptions } from '../src/recorder/record.ts'
import { snapshot } from '../src/recorder/serialize.ts'
import { frameDocument } from '../src/shared/dom.ts'
import { Mirror } from '../src/shared/mirror.ts'
import type { RecordedEvent, SerializedDocument, SerializedElement, SerializedNode } from '../src/shared/types.ts'

const UNMASKED = { maskInputs: false }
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
  const overTheWire = JSON.stringify(snapshot(source, sourceMirror, UNMASKED))

  const target = openPage()
  const targetMirror = new Mirror()
  new PageBuilder(target, targetMirror).rebuild(JSON.parse(overTheWire) as SerializedDocument)
  return { target, sourceMirror, targetMirror }
}

/** Records a page and applies every event to a second page as soon as it arrives. */
export function mirrorPage(page: string | Document, options: RecordOptions = UNMASKED) {
  const source = typeof page === 'string' ? openPage(page) : page
  const target = openPage()
  const replayed = new PageBuilder(target, new Mirror())
  const events: RecordedEvent[] = []
  const stop = record(source, (event) => {
    const received = JSON.parse(JSON.stringify(event)) as RecordedEvent
    events.push(received)
    applyEvent(received, replayed)
  }, options)
  recordings.push(stop)
  return { source, target, events, stop }
}

export const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** Lists every node in order. Unlike outerHTML, this shows text node boundaries, shadow roots and frames. */
export function outline(root: Node, depth = 0): string[] {
  const attributes = 'attributes' in root ? [...(root as Element).attributes] : []
  const label = [root.nodeName, root.nodeValue, ...attributes.map(({ name, value }) => `${name}=${value}`).sort()]
  const inner = 'attributes' in root ? ((root as Element).shadowRoot ?? frameDocument(root as Element)) : null
  return [
    `${depth} ${label.join(' ')}`,
    ...(inner ? outline(inner, depth + 100) : []),
    ...[...root.childNodes].flatMap((child) => outline(child, depth + 1)),
  ]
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
