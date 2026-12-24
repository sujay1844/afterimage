import type { Recording } from './record.ts'

const SAMPLE_INTERVAL = 50
const SEND_INTERVAL = 500

export function watchPointer({ serializer, send, listen, every, source }: Recording) {
  let points: { x: number; y: number; time: number }[] = []

  every(SEND_INTERVAL, () => {
    if (points.length === 0) return
    const now = Date.now()
    send({ type: 'mouse', points: points.map(({ x, y, time }) => [x, y, now - time]) })
    points = []
  })

  return {
    watchDocument(document: Document) {
      listen<MouseEvent>(document, 'mousemove', (event) => {
        const time = Date.now()
        if (time - (points.at(-1)?.time ?? 0) >= SAMPLE_INTERVAL) points.push({ ...toPagePoint(event, source), time })
      })
      listen<MouseEvent>(document, 'click', (event) => {
        const id = serializer.mirror.getId(event.composedPath()[0] as Node)
        const byPage = event.isTrusted ? undefined : true
        if (id !== undefined) send({ type: 'click', id, ...toPagePoint(event, source), byPage })
      })
    },
  }
}

/** Events inside a frame are relative to that frame. */
function toPagePoint(event: MouseEvent, source: Document): { x: number; y: number } {
  let { clientX: x, clientY: y, view } = event
  while (view && view !== source.defaultView && view.frameElement) {
    const frame = view.frameElement.getBoundingClientRect()
    x += frame.left
    y += frame.top
    view = view.parent
  }
  return { x: Math.round(x), y: Math.round(y) }
}
