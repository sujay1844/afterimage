import type { ReactNode } from 'react'
import { api, useLoaded } from './api.ts'
import { formatAgo, formatDuration, formatSeconds, plural, userName } from './format.ts'
import { Link } from './router.tsx'

const HITS_SHOWN = 6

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
          {plural(results.length, 'visitor session')} showed “{query}”
        </h1>
      </div>
      <ul className="results">
        {results.map(({ session, hits }) => (
          <li key={session.id}>
            <h2>
              <Link href={`/sessions/${session.id}`}>{userName(session)}</Link>
              <span>{formatAgo(session.startedAt)}</span>
            </h2>
            <ul>
              {hits.slice(0, HITS_SHOWN).map(({ nodeId, text, from, to }) => (
                <li key={`${nodeId}-${from}`}>
                  <Link href={`/sessions/${session.id}?t=${from - session.startedAt}&node=${nodeId}`} className="hit">
                    <time>{formatDuration(from - session.startedAt)}</time>
                    <span>{highlight(text, query)}</span>
                    <small>{to >= session.endedAt ? 'until the end' : `for ${formatSeconds(to - from)}`}</small>
                  </Link>
                </li>
              ))}
            </ul>
            {hits.length > HITS_SHOWN && <p className="more">and {hits.length - HITS_SHOWN} more</p>}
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
