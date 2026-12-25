import { type ReactNode, useState } from 'react'
import { formatDuration } from './format.ts'
import { Link } from './router.tsx'

const SHOWN = 6

export type Hit = { key: string; href: string; /** Since the session started. */ time: number; text: ReactNode; note: string }

/** Moments in sessions, each a link to that moment. */
export function HitList({ hits }: { hits: Hit[] }) {
  const [showsAll, setShowsAll] = useState(false)
  return (
    <>
      <ul>
        {(showsAll ? hits : hits.slice(0, SHOWN)).map(({ key, href, time, text, note }) => (
          <li key={key}>
            <Link href={href} className="hit">
              <time>{formatDuration(time)}</time>
              <span>{text}</span>
              <small>{note}</small>
            </Link>
          </li>
        ))}
      </ul>
      {!showsAll && hits.length > SHOWN && (
        <button type="button" className="more" onClick={() => setShowsAll(true)}>
          Show all {hits.length}
        </button>
      )}
    </>
  )
}
