import type { SessionSummary } from '../shared/protocol.ts'
import { api, type Filter, useLoaded } from './api.ts'
import { formatAgo, formatDevice, formatDuration, pathOf, plural, userName } from './format.ts'
import { Icon, type IconName } from './icons.tsx'
import { Link, useUrl } from './router.tsx'

const FILTERS: Record<Filter, string> = { all: 'All', errors: 'With errors', frustrated: 'Frustrated' }
const EMPTY: Record<Filter, string> = {
  all: 'No sessions yet.',
  errors: 'No sessions with errors.',
  frustrated: 'Nobody has clicked in frustration.',
}

export function SessionList() {
  const filter = (useUrl().searchParams.get('filter') ?? 'all') as Filter
  const { data: sessions, error } = useLoaded(filter, (signal) => api.sessions(filter, signal), 4000)

  return (
    <>
      <div className="list-head">
        <h1>Sessions</h1>
        <nav className="tabs" aria-label="Filter sessions">
          {Object.entries(FILTERS).map(([value, label]) => (
            <Link key={value} href={value === 'all' ? '/' : `/?filter=${value}`} aria-current={value === filter || undefined}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {error && <p role="alert">Sessions could not be loaded: {error}</p>}
      {sessions?.length === 0 && (
        <div className="empty">
          <p>{EMPTY[filter]}</p>
          {filter === 'all' && (
            <p>
              <a href="/shop/" target="_blank">
                Visit the demo shop
              </a>{' '}
              and your visit will show up here while it happens.
            </p>
          )}
        </div>
      )}
      {sessions && sessions.length > 0 && (
        <ul className="sessions">
          {sessions.map((session) => (
            <li key={session.id}>
              <SessionRow session={session} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export function SessionRow({ session }: { session: SessionSummary }) {
  return (
    <Link href={`/sessions/${session.id}`} className="row">
      <span className="who">
        <strong>{userName(session)}</strong>
        <span>{session.isLive ? <LiveBadge /> : formatAgo(session.startedAt)}</span>
      </span>
      <span className="where">
        <strong>{session.title || 'Untitled page'}</strong>
        <span>
          {plural(session.pageCount, 'page')}, last {pathOf(session.url)}
        </span>
      </span>
      <span className="device">{formatDevice(session)}</span>
      <Signals session={session} />
      <span className="length">
        <strong>{formatDuration(session.endedAt - session.startedAt)}</strong>
        <span>{formatDuration(session.activeMs)} active</span>
      </span>
    </Link>
  )
}

export function LiveBadge() {
  return <span className="live">Live</span>
}

export function Signals({ session }: { session: SessionSummary }) {
  const signals: [kind: IconName, count: number, noun: string][] = [
    ['error', session.errorCount, 'error'],
    ['rage', session.rageCount, 'rage click'],
    ['dead', session.deadCount, 'dead click'],
  ]
  return (
    <span className="signals">
      {signals.map(
        ([kind, count, noun]) =>
          count > 0 && (
            <span key={kind} className={`signal ${kind}`}>
              <Icon name={kind} size={16} />
              {plural(count, noun)}
            </span>
          ),
      )}
    </span>
  )
}
