import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { Player } from '../player/player.ts'
import type { LiveMessage, SessionDetail } from '../shared/protocol.ts'
import { api, useLoaded } from './api.ts'
import { DeleteButton } from './DeleteButton.tsx'
import { formatBytes, formatDevice, formatDuration, userName } from './format.ts'
import { Icon } from './icons.tsx'
import { Link, useUrl } from './router.tsx'
import { LiveBadge } from './SessionList.tsx'
import { StepPanel } from './StepPanel.tsx'
import { isReproducible, TestButton } from './TestButton.tsx'
import { Timeline } from './Timeline.tsx'

const SPEEDS = [1, 2, 4, 8]
const SKIP = 5000

export function SessionView({ id, back }: { id: string; back: string }) {
  const [isLive, setIsLive] = useState(false)
  const { data: session, error } = useLoaded(`${id} ${isLive}`, (signal) => api.session(id, signal))
  useEffect(() => {
    if (session) document.title = `${userName(session)} · Afterimage`
  }, [session])

  return (
    <div className="session">
      <header className="session-head">
        <Link href={back} className="button quiet" aria-label="Back" title="Back">
          <Icon name="back" />
        </Link>
        {session && (
          <>
            <div className="session-title">
              <h1>{userName(session)}</h1>
              <p>
                {formatDevice(session)}, {formatBytes(session.storedBytes)} stored
                {session.gapCount > 0 && `, ${session.gapCount} missing parts`}
              </p>
            </div>
            {session.isLive && (
              <button type="button" className="button" aria-pressed={isLive} onClick={() => setIsLive(!isLive)}>
                {isLive ? 'Back to the recording' : 'Watch live'}
              </button>
            )}
            {session.markers.some(isReproducible) && <TestButton session={session} />}
            {session.canDelete && <DeleteButton session={session} />}
          </>
        )}
      </header>
      {error && (
        <p role="alert" className="notice">
          {error}. <Link href="/">See all sessions</Link>
        </p>
      )}
      {session && (isLive ? <LiveView id={id} onEnd={() => setIsLive(false)} /> : <Recording key={session.endedAt} session={session} />)}
    </div>
  )
}

function Recording({ session }: { session: SessionDetail }) {
  const { searchParams } = useUrl()
  const start = session.startedAt + (Number(searchParams.get('t')) || 0)
  const node = Number(searchParams.get('node')) || null
  const container = useRef<HTMLDivElement>(null)
  const theater = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<Player | null>(null)

  useEffect(() => {
    const { startedAt: from, endedAt: to, blocks, idle, id } = session
    const created = new Player(container.current!, { from, to, blocks, idle, load: (ordinal) => api.block(id, ordinal) })
    setPlayer(created)
    return () => created.destroy()
  }, [session])

  useEffect(() => {
    if (!player) return
    // The text only just appeared at this moment, so give it time to be part of the picture.
    if (!node) return player.playFrom(start)
    player.pause()
    void player.seek(start + 50).then((isThere) => isThere && player.stage.highlight(node))
  }, [player, start, node])

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!player || event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target as Element
    // These have their own use for the key.
    const isTaken = target.closest(event.key === ' ' ? 'button, a, input, dialog' : 'dialog, [role=slider], [role=tab]')
    if (isTaken || target.matches('input:not([type=checkbox])')) return
    if (event.key === ' ') toggle(player)
    else if (event.key === 'ArrowLeft') void player.seek(player.time - SKIP)
    else if (event.key === 'ArrowRight') void player.seek(player.time + SKIP)
    else return
    event.preventDefault()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  return (
    <div className="watch">
      <div className="theater" ref={theater}>
        <div className="screen" ref={container} onClick={() => player && toggle(player)} />
        {player && <Controls player={player} session={session} onExpand={() => toggleFullscreen(theater.current!)} />}
      </div>
      {player && <StepPanel player={player} session={session} />}
    </div>
  )
}

function Controls({ player, session, onExpand }: { player: Player; session: SessionDetail; onExpand: () => void }) {
  const { status, wantsPlay, speed, skipsIdle, isSkipping, error } = usePlayerState(player)
  const time = usePlayerTime(player)
  const [label, icon] = wantsPlay
    ? (['Pause', 'pause'] as const)
    : status === 'ended'
      ? (['Play again', 'restart'] as const)
      : (['Play', 'play'] as const)

  return (
    <div className="controls">
      {error && <p role="alert">This part could not be loaded: {error}</p>}
      <Timeline player={player} session={session} />
      <div className="buttons">
        <button type="button" className="button play" aria-label={label} title={label} onClick={() => toggle(player)}>
          <Icon name={icon} size={22} />
        </button>
        <span className="clock">
          {formatDuration(time - session.startedAt)} <span>/ {formatDuration(session.endedAt - session.startedAt)}</span>
        </span>
        <span className="hint" role="status">
          {isSkipping ? 'Skipping a quiet part' : status === 'loading' ? 'Loading' : ''}
        </span>
        <label className="toggle">
          <input type="checkbox" checked={skipsIdle} onChange={(event) => player.setSkipsIdle(event.target.checked)} />
          Skip quiet parts
        </label>
        <div className="segmented" role="group" aria-label="Speed">
          {SPEEDS.map((value) => (
            <button key={value} type="button" aria-pressed={value === speed} onClick={() => player.setSpeed(value)}>
              {value}×
            </button>
          ))}
        </div>
        <button type="button" className="button quiet" aria-label="Full screen" title="Full screen" onClick={onExpand}>
          <Icon name="expand" />
        </button>
      </div>
    </div>
  )
}

function LiveView({ id, onEnd }: { id: string; onEnd: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  const [end, setEnd] = useState<string | null>(null)

  useEffect(() => {
    const player = new Player(container.current!, { from: 0, to: 0, blocks: [], idle: [], load: async () => [] })
    const source = new EventSource(`/api/sessions/${id}/live`)
    source.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data) as LiveMessage
      if (message.type === 'events') return player.follow(message.events)
      source.close()
      setEnd('The visitor has left.')
    })
    // The browser connects again by itself, unless the server has said no.
    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) setEnd('This visit cannot be watched live any more.')
    })
    return () => {
      source.close()
      player.destroy()
    }
  }, [id])

  return (
    <div className="watch">
      <div className="theater">
        <div className="screen" ref={container} />
        <div className="controls live-controls">
          {end ? (
            <>
              {end}
              <button type="button" className="button" onClick={onEnd}>
                Watch the recording
              </button>
            </>
          ) : (
            <>
              <LiveBadge /> You see what the visitor sees, about a second later.
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function toggle(player: Player): void {
  if (player.state.wantsPlay) player.pause()
  else player.play()
}

function toggleFullscreen(element: HTMLElement): void {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void element.requestFullscreen()
}

export function usePlayerState(player: Player) {
  return useSyncExternalStore(
    (listener) => player.subscribe(listener),
    () => player.state,
  )
}

/** Changes four times a second, which is enough for text. */
export function usePlayerTime(player: Player): number {
  const [time, setTime] = useState(player.time)
  useEffect(() => {
    const timer = setInterval(() => setTime(player.time), 250)
    const unsubscribe = player.subscribe(() => setTime(player.time))
    return () => {
      clearInterval(timer)
      unsubscribe()
    }
  }, [player])
  return time
}
