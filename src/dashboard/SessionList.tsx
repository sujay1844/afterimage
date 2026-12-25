import type { SessionSummary } from '../shared/protocol.ts'
import { api, useLoaded } from './api.ts'
import { formatAgo, formatDuration, pathOf, plural, userName } from './format.ts'
import { Icon, type IconName } from './icons.tsx'
import { Link, momentBefore } from './router.tsx'
import { MARKER_NAMES } from './Timeline.tsx'

export function SessionList() {
  const { data: sessions, error } = useLoaded('sessions', (signal) => api.sessions(signal), 4000)
  if (error) return <p role="alert">Sessions could not be loaded: {error}</p>
  if (sessions?.length === 0) {
    return (
      <div className="empty">
        <p>No sessions yet.</p>
        <p>
          <a href="/shop/" target="_blank">
            Visit the demo shop
          </a>{' '}
          and your visit will show up here while it happens. Or run <code>pnpm visitors</code> to send six made-up customers.
        </p>
      </div>
    )
  }
  return (
    sessions && (
      <ul className="sessions">
        {sessions.map((session) => (
          <li key={session.id}>
            <SessionRow session={session} />
          </li>
        ))}
      </ul>
    )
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
          href={momentBefore(session.id, problem.at - startedAt)}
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
