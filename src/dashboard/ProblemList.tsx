import { api, useLoaded } from './api.ts'
import { formatAgo, plural, userName } from './format.ts'
import { HitList } from './HitList.tsx'
import { Icon, type IconName } from './icons.tsx'
import { momentBefore } from './router.tsx'
import { MARKER_NAMES } from './Timeline.tsx'

export function ProblemList() {
  const { data: problems, error } = useLoaded('problems', (signal) => api.problems(signal), 4000)
  if (error) return <p role="alert">Problems could not be loaded: {error}</p>
  if (problems?.length === 0) return <p className="empty">Nothing has gone wrong.</p>
  return (
    <ul className="results">
      {problems?.map(({ kind, label, occurrences }) => (
        <li key={`${kind} ${occurrences[0]!.sessionId} ${label}`}>
          <h2 className={`problem ${kind}`}>
            <Icon name={kind as IconName} size={18} />
            <strong>{label}</strong>
            <span>
              {MARKER_NAMES[kind]}, {plural(occurrences.length, 'visitor')}
            </span>
          </h2>
          <HitList
            hits={occurrences.map(({ sessionId, user, startedAt, title, at }) => ({
              key: sessionId,
              href: momentBefore(sessionId, at - startedAt),
              time: at - startedAt,
              text: (
                <>
                  <b>{userName({ user, id: sessionId })}</b> {title}
                </>
              ),
              note: formatAgo(at),
            }))}
          />
        </li>
      ))}
    </ul>
  )
}
