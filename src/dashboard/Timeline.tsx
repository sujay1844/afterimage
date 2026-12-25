import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { Player } from '../player/player.ts'
import type { Marker, SessionDetail } from '../shared/protocol.ts'
import { formatDuration } from './format.ts'
import { Icon } from './icons.tsx'
import { Preview } from './Preview.tsx'
import { LEAD_IN } from './router.tsx'

const STEP = 5000
/** Markers closer together than this many pixels are shown as one. */
const CLUSTER_DISTANCE = 26
/** Worst first. */
const SEVERITY: Marker['kind'][] = ['error', 'console', 'request', 'rage', 'dead', 'navigate']
export const MARKER_NAMES: Record<Marker['kind'], string> = {
  error: 'Error',
  console: 'Console error',
  request: 'Failed request',
  rage: 'Rage clicks',
  dead: 'Click without effect',
  navigate: 'Page',
}

export function Timeline({ player, session }: { player: Player; session: SessionDetail }) {
  const { startedAt, endedAt, markers, activity, idle } = session
  const duration = Math.max(endedAt - startedAt, 1)
  const track = useRef<HTMLDivElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<{ time: number; hasPicture: boolean } | null>(null)
  const [width, setWidth] = useState(1000)
  const clusters = useMemo(() => cluster(markers, startedAt, (duration * CLUSTER_DISTANCE) / width), [session, width])
  const share = (time: number) => (time - startedAt) / duration

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    observer.observe(track.current!)
    return () => observer.disconnect()
  }, [])

  // The playhead moves on every frame, so it bypasses React.
  useEffect(() => {
    let frame = requestAnimationFrame(function move() {
      const progress = share(player.time)
      playhead.current!.style.left = `${progress * 100}%`
      track.current!.style.setProperty('--progress', String(progress))
      track.current!.ariaValueNow = String(Math.round((player.time - startedAt) / 1000))
      track.current!.ariaValueText = formatDuration(player.time - startedAt)
      frame = requestAnimationFrame(move)
    })
    return () => cancelAnimationFrame(frame)
  }, [player])

  const timeAt = ({ clientX }: PointerEvent) => {
    const { left, width } = track.current!.getBoundingClientRect()
    return startedAt + Math.min(Math.max((clientX - left) / width, 0), 1) * duration
  }
  const onPointerMove = (event: PointerEvent) => {
    const time = timeAt(event)
    const isDragging = event.currentTarget.hasPointerCapture(event.pointerId)
    // While dragging, the player itself shows the page.
    setPreview({ time, hasPicture: event.pointerType === 'mouse' && !isDragging })
    if (isDragging) void player.seek(time)
  }
  const onPointerDown = (event: PointerEvent) => {
    const time = timeAt(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    setPreview({ time, hasPicture: false })
    void player.seek(time)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const targets: Record<string, number> = {
      ArrowLeft: player.time - STEP,
      ArrowRight: player.time + STEP,
      Home: startedAt,
      End: endedAt,
    }
    const target = targets[event.key]
    if (target === undefined) return
    event.preventDefault()
    void player.seek(target)
  }

  return (
    <div className="timeline">
      <div className="markers">
        {clusters.map(({ at, kind, members }) => (
          <button
            key={at}
            type="button"
            className={`marker ${kind}`}
            style={{ left: `${share(at) * 100}%` }}
            aria-label={`${MARKER_NAMES[kind]} at ${formatDuration(at - startedAt)}: ${members[0]!.label}`}
            onClick={() => player.playFrom(Math.max(at - LEAD_IN, startedAt))}
          >
            <Icon name={kind} size={16} />
            {members.length > 1 && <span className="count">{members.length}</span>}
            <span className="tooltip" data-side={share(at) > 0.7 ? 'left' : 'right'}>
              {members.slice(0, 4).map((marker, index) => (
                <span key={index}>
                  <b>{MARKER_NAMES[marker.kind]}</b> {marker.label}
                </span>
              ))}
              {members.length > 4 && <span>and {members.length - 4} more</span>}
            </span>
          </button>
        ))}
      </div>
      <div
        ref={track}
        className="track"
        role="slider"
        tabIndex={0}
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        aria-valuenow={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setPreview(null)}
        onKeyDown={onKeyDown}
      >
        {idle.map(({ from, to }) => (
          <div key={from} className="quiet-part" style={{ left: `${share(from) * 100}%`, width: `${(share(to) - share(from)) * 100}%` }} />
        ))}
        <div className="activity" aria-hidden="true">
          {activity.map((level, index) => (
            <i key={index} style={{ height: `${level === 0 ? 0 : 12 + level * 88}%` }} />
          ))}
        </div>
        <div ref={playhead} className="playhead" />
        {preview !== null && (
          <div className="preview" style={{ '--at': `${share(preview.time) * 100}%`, '--shape': session.width / session.height } as CSSProperties}>
            {preview.hasPicture && <Preview player={player} time={preview.time} />}
            <span>{formatDuration(preview.time - startedAt)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

type Cluster = { at: number; kind: Marker['kind']; members: Marker[] }

function cluster(markers: Marker[], start: number, distance: number): Cluster[] {
  const clusters: Marker[][] = []
  for (const marker of markers) {
    if (marker.kind === 'navigate') continue
    const last = clusters.at(-1)
    if (last && marker.at - last[0]!.at < distance) last.push(marker)
    else clusters.push([marker])
  }
  return clusters.map((members) => {
    const kind = SEVERITY.find((candidate) => members.some((marker) => marker.kind === candidate))!
    return { at: Math.max(members[0]!.at, start), kind, members }
  })
}
