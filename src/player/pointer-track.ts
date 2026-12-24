import type { RecordedEvent } from '../shared/types.ts'

type Point = { at: number; x: number; y: number }

/** A longer pause means the cursor stood still in between, instead of moving slowly. */
const MAX_GLIDE = 200

/**
 * Where the cursor was at any time.
 *
 * Positions are recorded every 50 ms and sent every 500 ms, so the events have to be read ahead of time, and the gaps
 * between positions filled in.
 */
export class PointerTrack {
  private points: Point[] = []

  add(events: RecordedEvent[]): void {
    for (const event of events) {
      if (event.type === 'click') this.points.push({ at: event.timestamp, x: event.x, y: event.y })
      if (event.type === 'snapshot' && event.pointer) {
        this.points.push({ at: event.timestamp, x: event.pointer[0], y: event.pointer[1] })
      }
      if (event.type !== 'mouse') continue
      for (const [x, y, age] of event.points) this.points.push({ at: event.timestamp - age, x, y })
    }
    this.points.sort((a, b) => a.at - b.at)
  }

  clear(): void {
    this.points = []
  }

  at(time: number): { x: number; y: number } | null {
    const index = this.points.findLastIndex((point) => point.at <= time)
    const from = this.points[index]
    if (!from) return null
    const to = this.points[index + 1]
    if (!to) return from
    const glideStart = Math.max(from.at, to.at - MAX_GLIDE)
    const progress = Math.max(0, (time - glideStart) / Math.max(to.at - glideStart, 1))
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress }
  }
}
