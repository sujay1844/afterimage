import { afterEach } from 'vitest'
import { Mirror } from '../src/mirror'
import { rebuild } from '../src/rebuild'
import { snapshot } from '../src/snapshot'
import type { SerializedDocument, SerializedElement, SerializedNode } from '../src/types'

const frames: HTMLIFrameElement[] = []

afterEach(() => {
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
