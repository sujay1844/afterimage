import type { MarkerKind, Problem } from '../shared/protocol.ts'

export type Occurrence = Problem['occurrences'][number] & { kind: MarkerKind; label: string }

/** Puts the same failure of different visitors together, the most common one first. */
export function groupProblems(occurrences: Occurrence[]): Problem[] {
  const latestFirst = occurrences.toSorted((a, b) => b.at - a.at)
  const groups = Map.groupBy(latestFirst, ({ kind, label }) => `${kind} ${shapeOf(kind, label)}`)
  return Array.from(groups.values(), (group) => {
    const { kind, label } = group[0]!
    // Someone who ran into it several times is listed once, with the first time.
    const bySession = new Map(group.map(({ kind: _kind, label: _label, ...occurrence }) => [occurrence.sessionId, occurrence]))
    return { kind, label, occurrences: [...bySession.values()] }
  }).sort((a, b) => b.occurrences.length - a.occurrences.length)
}

/** What stays the same when only an id or an amount differs. */
function shapeOf(kind: MarkerKind, label: string): string {
  if (kind !== 'request') return label.replace(/\d+/g, '#')
  return label.replace(/\?\S*/, '').replace(/\/(?!v\d+\b)[^\s/]*\d[^\s/]*/g, '/#')
}
