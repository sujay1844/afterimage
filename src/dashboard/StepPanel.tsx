import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { Step } from '../engine/steps.ts'
import type { Player } from '../player/player.ts'
import type { SessionDetail } from '../shared/protocol.ts'
import { api, useLoaded } from './api.ts'
import { formatDuration, pathOf } from './format.ts'
import { Icon, type IconName } from './icons.tsx'
import { usePlayerTime } from './SessionView.tsx'
import { MARKER_NAMES } from './Timeline.tsx'

type Entry = { at: number; icon: IconName; text: string; detail?: string; tone?: 'bad' | 'warn' }
type Tab = 'steps' | 'console' | 'network'

const TABS: Record<Tab, string> = { steps: 'Story', console: 'Console', network: 'Network' }
const EMPTY: Record<Tab, string> = {
  steps: 'Nothing happened in this session.',
  console: 'The page wrote nothing to the console.',
  network: 'The page made no requests.',
}

export function StepPanel({ player, session }: { player: Player; session: SessionDetail }) {
  const [tab, setTab] = useState<Tab>('steps')
  const { data: steps, error } = useLoaded(`${session.id} ${session.endedAt}`, (signal) => api.steps(session.id, signal))
  const entries = useMemo(() => steps && toEntries(steps, session), [steps, session])
  const time = usePlayerTime(player)
  const list = useRef<HTMLOListElement>(null)
  const shown = entries?.[tab] ?? []
  const current = shown.findLastIndex(({ at }) => at <= time)

  useEffect(() => {
    const container = list.current
    const item = container?.children[current] as HTMLElement | undefined
    if (!container || !item || container.matches(':hover')) return
    // Unlike scrollIntoView, this never scrolls the page itself.
    container.scrollTo({ top: item.offsetTop - container.clientHeight / 2, behavior: 'smooth' })
  }, [current, tab])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    const names = Object.keys(TABS) as Tab[]
    const next = (names.indexOf(tab) + step + names.length) % names.length
    setTab(names[next]!)
    ;(event.currentTarget.children[next] as HTMLElement).focus()
  }

  return (
    <aside className="panel" aria-label="What happened">
      <div className="tabs" role="tablist" onKeyDown={onKeyDown}>
        {(Object.keys(TABS) as Tab[]).map((value) => (
          <button
            key={value}
            id={`tab-${value}`}
            type="button"
            role="tab"
            aria-selected={value === tab}
            aria-controls="happened"
            tabIndex={value === tab ? 0 : -1}
            onClick={() => setTab(value)}
          >
            {TABS[value]}
            {entries && entries[value].length > 0 && <small>{entries[value].length}</small>}
          </button>
        ))}
      </div>
      {error && <p role="alert">This could not be loaded: {error}</p>}
      <div id="happened" className="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {entries && shown.length === 0 && <p className="empty">{EMPTY[tab]}</p>}
      <ol ref={list} className={tab}>
        {shown.map((entry, index) => (
          <li key={index}>
            <button
              type="button"
              className={entry.tone}
              aria-current={index === current || undefined}
              onClick={() => void player.seek(Math.max(entry.at - 300, session.startedAt))}
            >
              <time>{formatDuration(entry.at - session.startedAt)}</time>
              <Icon name={entry.icon} size={16} />
              <span>
                {entry.text}
                {entry.detail && <small>{entry.detail}</small>}
              </span>
            </button>
          </li>
        ))}
      </ol>
      </div>
    </aside>
  )
}

function toEntries(steps: Step[], { markers }: SessionDetail): Record<Tab, Entry[]> {
  const frustration = markers
    .filter(({ kind }) => kind === 'rage' || kind === 'dead')
    .map(({ at, kind, label }): Entry => ({ at, icon: kind as IconName, text: MARKER_NAMES[kind], detail: label, tone: 'warn' }))
  // The console has the stack.
  const story = mergeRepeats(steps.filter(isStory).map((step) => toEntry(step.kind === 'error' ? { ...step, stack: undefined } : step)))
  return {
    steps: [...story, ...frustration].sort((a, b) => a.at - b.at),
    console: steps.filter(({ kind }) => kind === 'console' || kind === 'error').map(toEntry),
    network: steps.filter(({ kind }) => kind === 'request').map(toEntry),
  }
}

/** Clicking the same thing five times is one line, not five. */
function mergeRepeats(entries: Entry[]): Entry[] {
  const merged: { entry: Entry; count: number }[] = []
  for (const entry of entries) {
    const last = merged.at(-1)
    if (last && entry.icon === 'click' && last.entry.text === entry.text) last.count++
    else merged.push({ entry, count: 1 })
  }
  return merged.map(({ entry, count }) => (count > 1 ? { ...entry, detail: `${count} times` } : entry))
}

function isStory(step: Step): boolean {
  if (step.kind === 'console') return step.level === 'error'
  return step.kind !== 'request' || hasFailed(step.status)
}

function hasFailed(status: number): boolean {
  return status === 0 || status >= 400
}

function toEntry(step: Step): Entry {
  const { at } = step
  switch (step.kind) {
    case 'navigate':
      return { at, icon: 'navigate', text: step.title || 'Untitled page', detail: pathOf(step.url) }
    case 'click':
      return { at, icon: 'click', text: `Clicked ${step.label}` }
    case 'fill':
      return { at, icon: 'fill', text: `Filled in ${step.label}`, detail: step.value }
    case 'check':
      return { at, icon: 'check', text: `${step.isChecked ? 'Ticked' : 'Unticked'} ${step.label}` }
    case 'select':
      return { at, icon: 'select', text: step.options.length > 0 ? `Chose ${step.options.join(', ')}` : 'Chose nothing', detail: step.label }
    case 'upload':
      return { at, icon: 'fill', text: `Chose a file for ${step.label}` }
    case 'press':
      return { at, icon: 'press', text: `Pressed ${step.key}`, detail: step.label }
    case 'console': {
      const tone = ({ error: 'bad', warn: 'warn' } as const)[step.level as 'error' | 'warn']
      return { at, icon: 'console', text: step.text, tone }
    }
    case 'error':
      return { at, icon: 'error', text: step.message, detail: step.stack, tone: 'bad' }
    case 'request': {
      const result = step.status === 0 ? 'no response' : String(step.status)
      const tone = hasFailed(step.status) ? 'bad' : undefined
      return { at, icon: 'request', text: `${step.method} ${pathOf(step.url)}`, detail: `${result}, ${step.duration} ms`, tone }
    }
  }
}
