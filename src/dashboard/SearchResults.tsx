import type { ReactNode } from 'react'
import { api, useLoaded } from './api.ts'
import { formatAgo, formatSeconds, plural, userName } from './format.ts'
import { HitList } from './HitList.tsx'
import { Link } from './router.tsx'

export function SearchResults({ query: latest }: { query: string }) {
  // While the next search is running, the results still belong to the one before.
  const { data: results, error, key: query = latest } = useLoaded(latest, (signal) => api.search(latest, signal))
  if (error) return <p role="alert">The search failed: {error}</p>
  if (!results) return null
  if (results.length === 0) {
    return (
      <div className="empty">
        <p>Nobody has seen “{query}”.</p>
        <p>Search looks for whole phrases in the text that was on the page. Masked text cannot be found.</p>
      </div>
    )
  }
  return (
    <>
      <div className="list-head">
        <h1>
          {plural(results.length, 'session')} showed “{query}”
        </h1>
      </div>
      <ul className="results">
        {results.map(({ session, hits }) => (
          <li key={session.id}>
            <h2>
              <Link href={`/sessions/${session.id}`}>{userName(session)}</Link>
              <span>{formatAgo(session.startedAt)}</span>
            </h2>
            <HitList
              hits={hits.map(({ nodeId, text, from, to }) => ({
                key: `${nodeId}-${from}`,
                href: `/sessions/${session.id}?t=${from - session.startedAt}&node=${nodeId}`,
                time: from - session.startedAt,
                text: highlight(text, query),
                note: to >= session.endedAt ? 'until the end' : `for ${formatSeconds(to - from)}`,
              }))}
            />
          </li>
        ))}
      </ul>
    </>
  )
}

function highlight(text: string, query: string): ReactNode {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? []
  const match = new RegExp(words.join('[^\\p{L}\\p{N}]+'), 'iu').exec(text)
  if (!match) return text
  const end = match.index + match[0].length
  return (
    <>
      {text.slice(0, match.index)}
      <mark>{match[0]}</mark>
      {text.slice(end)}
    </>
  )
}
