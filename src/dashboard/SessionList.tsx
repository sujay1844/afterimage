import type { SessionSummary } from '../shared/protocol.ts'
import { api, type Filter, useLoaded } from './api.ts'
import { formatAgo, formatDuration, pathOf, plural, userName } from './format.ts'
import { Icon, type IconName } from './icons.tsx'
import { Link, useUrl } from './router.tsx'
import { LEAD_IN, MARKER_NAMES } from './Timeline.tsx'

const FILTERS: Record<Filter, string> = { all: 'All', problems: 'With problems' }
const EMPTY: Record<Filter, string> = {
  all: 'No sessions yet.',
  problems: 'Nothing has gone wrong.',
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
              and your visit will show up here while it happens. Or run <code>pnpm visitors</code> to send five made-up customers.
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

function SessionRow({ session }: { session: SessionSummary }) {
  const { problem, startedAt, endedAt } = session
  return (
    <div className="row">
      <Link href={`/sessions/${session.id}`} className="who">
        <strong>{userName(session)}</strong>
        <span>{session.isLive ? <LiveBadge /> : formatAgo(startedAt)}</span>
      </Link>
      <span className="where">
        <strong>{session.title || 'Untitled page'}</strong>
        <span>
          {plural(session.pageCount, 'page')}, last {pathOf(session.url)}
        </span>
      </span>
      {problem && (
        <Link
          href={`/sessions/${session.id}?t=${Math.max(problem.at - startedAt - LEAD_IN, 0)}`}
          className={`problem ${problem.kind}`}
        >
          <Icon name={problem.kind as IconName} size={16} />
          <strong>{problem.label}</strong>
          <span>
            {MARKER_NAMES[problem.kind]} at {formatDuration(problem.at - startedAt)}
          </span>
        </Link>
      )}
      <span className="length">{formatDuration(endedAt - startedAt)}</span>
    </div>
  )
}

export function LiveBadge() {
  return <span className="live">Live</span>
}
