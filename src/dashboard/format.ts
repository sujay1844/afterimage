import type { SessionSummary } from '../shared/protocol.ts'

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const [hours, minutes, rest] = parts.map((part) => String(part).padStart(2, '0'))
  return parts[0] ? `${parts[0]}:${minutes}:${rest}` : `${Number(minutes)}:${rest}`
}

/** For short stretches of time, such as how long a message was visible. */
export function formatSeconds(ms: number): string {
  return ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s` : formatDuration(ms)
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' })

export function formatAgo(time: number, now = Date.now()): string {
  const minutes = Math.round((time - now) / 60_000)
  if (minutes > -1) return 'just now'
  if (minutes > -60) return relative.format(minutes, 'minute')
  if (minutes > -24 * 60) return relative.format(Math.round(minutes / 60), 'hour')
  return new Date(time).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDevice({ userAgent, width, height }: Pick<SessionSummary, 'userAgent' | 'width' | 'height'>): string {
  const browser = [/Edg\//, /Firefox\//, /Chrome\//, /Safari\//].findIndex((pattern) => pattern.test(userAgent))
  const system = [/iPhone|iPad/, /Android/, /Mac OS/, /Windows/, /Linux/].findIndex((pattern) => pattern.test(userAgent))
  const names = [['Edge', 'Firefox', 'Chrome', 'Safari'][browser], ['iOS', 'Android', 'macOS', 'Windows', 'Linux'][system]]
  return [names.filter(Boolean).join(' on ') || 'Unknown browser', `${width} × ${height}`].join(', ')
}

export function userName({ user, id }: Pick<SessionSummary, 'user' | 'id'>): string {
  return user ?? `Visitor ${id.slice(0, 4)}`
}

export function pathOf(url: string): string {
  const parsed = URL.parse(url)
  return parsed ? parsed.pathname + parsed.search : url
}

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`
