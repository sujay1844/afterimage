import type { RecordedEvent } from './types.ts'

/** What the recorder sends. Batches of a session are numbered from 1, so a retry can never be counted twice. */
export type Batch = {
  sessionId: string
  sequence: number
  events: RecordedEvent[]
  user?: string
  /** The page is being closed or left. */
  isLeaving?: true
}

export type IngestReply = {
  /** Someone is watching, so the recorder should send more often. */
  isWatched: boolean
}

export type MarkerKind = 'error' | 'console' | 'request' | 'rage' | 'dead' | 'navigate'

/** Something worth pointing out on the timeline. */
export type Marker = { at: number; kind: MarkerKind; label: string }

export type SessionSummary = {
  id: string
  user: string | null
  startedAt: number
  endedAt: number
  /** Address and title of the last page. */
  url: string
  title: string
  pageCount: number
  userAgent: string
  width: number
  height: number
  eventCount: number
  /** The worst thing that went wrong, and of several equally bad ones the first. */
  problem: Marker | null
  /** Batches that never arrived. */
  gapCount: number
  storedBytes: number
  isLive: boolean
}

/** One failure, and everyone who ran into it, latest first. */
export type Problem = {
  kind: MarkerKind
  label: string
  occurrences: (Pick<SessionSummary, 'user' | 'startedAt' | 'title'> & { sessionId: string; at: number })[]
}

export type Period = { from: number; to: number }

export type BlockInfo = {
  ordinal: number
  /** A checkpoint holds one snapshot that sums up every block before it. */
  kind: 'events' | 'checkpoint'
  from: number
  to: number
  length: number
}

export type SessionDetail = SessionSummary & {
  markers: Marker[]
  blocks: BlockInfo[]
  /** User activity per slice of the session, from 0 to 1. */
  activity: number[]
  /** Stretches in which the user did nothing. */
  idle: Period[]
  canDelete: boolean
}

export type SearchHit = { sessionId: string; nodeId: number; text: string; from: number; to: number }

export type SearchResult = { session: SessionSummary; hits: SearchHit[] }

export type LiveMessage = { type: 'events'; events: RecordedEvent[] } | { type: 'end' }
