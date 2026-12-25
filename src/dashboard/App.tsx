import { type FormEvent, useEffect, useRef } from 'react'
import { Icon } from './icons.tsx'
import { ProblemList } from './ProblemList.tsx'
import { Link, navigate, useUrl } from './router.tsx'
import { SearchResults } from './SearchResults.tsx'
import { SessionList } from './SessionList.tsx'
import { SessionView } from './SessionView.tsx'

export function App() {
  const url = useUrl()
  const sessionId = /^\/sessions\/([\w-]+)$/.exec(url.pathname)?.[1]
  const query = url.searchParams.get('q') ?? ''
  /** The list that the current session was opened from. */
  const list = useRef('/')
  if (!sessionId) list.current = url.pathname + url.search
  useEffect(() => {
    if (!sessionId) document.title = query ? `${query} · Afterimage` : 'Afterimage'
  }, [sessionId, query])

  if (sessionId) return <SessionView key={sessionId} id={sessionId} back={list.current} />
  return (
    <div className="browse">
      <header className="masthead">
        <Link href="/" className="brand">
          <img src={new URL('./icon.svg', import.meta.url).href} alt="" width="28" height="28" />
          Afterimage
        </Link>
        <SearchBox key={query} query={query} />
      </header>
      <main>{query ? <SearchResults query={query} /> : <Home showsProblems={url.pathname === '/problems'} />}</main>
    </div>
  )
}

function Home({ showsProblems }: { showsProblems: boolean }) {
  return (
    <>
      <div className="list-head">
        <h1>{showsProblems ? 'Problems' : 'Sessions'}</h1>
        <nav className="tabs" aria-label="View">
          <Link href="/" aria-current={showsProblems ? undefined : 'page'}>
            Sessions
          </Link>
          <Link href="/problems" aria-current={showsProblems ? 'page' : undefined}>
            Problems
          </Link>
        </nav>
      </div>
      {showsProblems ? <ProblemList /> : <SessionList />}
    </>
  )
}

function SearchBox({ query }: { query: string }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('q')).trim()
    navigate(text ? `/?q=${encodeURIComponent(text)}` : '/')
  }
  return (
    <form role="search" className="search" onSubmit={submit}>
      <Icon name="search" />
      <input type="search" name="q" defaultValue={query} aria-label="Search" placeholder="Search anything a visitor saw" />
    </form>
  )
}
