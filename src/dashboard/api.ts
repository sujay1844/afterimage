import { useEffect, useState } from 'react'
import type { Step } from '../engine/steps.ts'
import type { Problem, SearchResult, SessionDetail, SessionSummary } from '../shared/protocol.ts'
import type { RecordedEvent } from '../shared/types.ts'

async function get(path: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(path, { signal })
  if (response.ok) return response
  const { error } = await response.json().catch(() => ({ error: response.statusText }))
  throw new Error(error)
}

const getJson = async <T>(path: string, signal?: AbortSignal) => (await get(path, signal)).json() as Promise<T>

export const api = {
  sessions: (signal?: AbortSignal) => getJson<SessionSummary[]>('/api/sessions', signal),
  problems: (signal?: AbortSignal) => getJson<Problem[]>('/api/problems', signal),
  session: (id: string, signal?: AbortSignal) => getJson<SessionDetail>(`/api/sessions/${id}`, signal),
  steps: (id: string, signal?: AbortSignal) => getJson<Step[]>(`/api/sessions/${id}/steps`, signal),
  block: (id: string, ordinal: number) => getJson<RecordedEvent[]>(`/api/sessions/${id}/blocks/${ordinal}`),
  search: (query: string, signal?: AbortSignal) =>
    getJson<SearchResult[]>(`/api/search?q=${encodeURIComponent(query)}`, signal),
  test: async (id: string) => (await get(`/api/sessions/${id}/test`)).text(),
  remove: async (id: string) => {
    const response = await fetch(`/api/sessions/${id}`, { method: 'DELETE' })
    if (!response.ok) throw new Error('The session could not be deleted')
  },
}

/** The key is the one the data belongs to. */
type Loaded<T> = { data?: T; error?: string; key?: string }

/** Loads again whenever the key changes, and keeps showing the old data until the new data is there. */
export function useLoaded<T>(key: string, load: (signal: AbortSignal) => Promise<T>, refreshEvery?: number): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({})
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const run = () =>
      load(signal).then(
        (data) => !signal.aborted && setState({ data, key }),
        ({ message }: Error) => !signal.aborted && setState(({ data, key }) => ({ data, key, error: message })),
      )
    void run()
    const timer = refreshEvery && setInterval(() => document.visibilityState === 'visible' && run(), refreshEvery)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [key])
  return state
}
