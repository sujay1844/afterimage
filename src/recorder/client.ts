import { record, type RecordOptions } from './record.ts'
import { storage } from './storage.ts'
import { Transport } from './transport.ts'

const STORAGE_KEY = 'replay:session'
const OPEN_KEY = 'replay:open'
/** Coming back after this long starts a new session. */
const IDLE_TIMEOUT = 30 * 60 * 1000

export type ClientOptions = RecordOptions & {
  /** Address of the replay server. */
  server: string
  writeKey: string
}

export type Client = {
  readonly sessionId: string
  /** Attaches a name or id of your own to the session. */
  identify(user: string): void
  stop(): void
}

type StoredSession = { id: string; lastSequence: number; lastActive: number }

/** Records the current page and sends it to the server. One session spans all pages of a site in the same tab. */
export function start(options: ClientOptions): Client {
  let recording = startRecording(options)
  const controller = new AbortController()

  // Going back can bring this page to life again, after other pages have continued the session.
  window.addEventListener(
    'pageshow',
    ({ persisted }) => {
      if (persisted) recording = startRecording(options, recording.user)
    },
    { signal: controller.signal },
  )

  return {
    get sessionId() {
      return recording.sessionId
    },
    identify: (user) => recording.identify(user),
    stop() {
      controller.abort()
      recording.stop()
    },
  }
}

function startRecording({ server, writeKey, ...options }: ClientOptions, user?: string) {
  const session = openSession()
  const controller = new AbortController()
  let stopRecording = () => {}

  const transport = new Transport({
    endpoint: new URL(`/ingest?key=${encodeURIComponent(writeKey)}`, server).href,
    sessionId: session.id,
    lastSequence: session.lastSequence,
    onSequence(sequence) {
      session.lastSequence = sequence
      session.lastActive = Date.now()
      storage.set(STORAGE_KEY, JSON.stringify(session))
    },
    onStop() {
      controller.abort()
      stopRecording()
    },
  })
  const recording = {
    sessionId: session.id,
    user,
    identify(name: string) {
      recording.user = name
      transport.identify(name)
    },
    stop() {
      if (controller.signal.aborted) return
      controller.abort()
      stopRecording()
      transport.sendFinal({ isLeaving: true })
      storage.set(OPEN_KEY, null)
    },
  }
  if (user) transport.identify(user)
  stopRecording = record(document, (event) => transport.add(event), { signals: true, ...options })
  // The first snapshot alone may have been too much.
  if (controller.signal.aborted) stopRecording()

  // A hidden page can be closed without any further event.
  const { signal } = controller
  const onHidden = () => document.visibilityState === 'hidden' && transport.sendFinal()
  document.addEventListener('visibilitychange', onHidden, { signal })
  window.addEventListener('pagehide', () => recording.stop(), { signal })
  return recording
}

/** Duplicating a tab copies its storage. The copy finds the session still open, and starts one of its own. */
function openSession(): StoredSession {
  const stored = storage.get(STORAGE_KEY)
  const session = stored ? (JSON.parse(stored) as StoredSession) : null
  const isInUse = storage.get(OPEN_KEY) !== null
  storage.set(OPEN_KEY, '1')
  if (session && !isInUse && Date.now() - session.lastActive < IDLE_TIMEOUT) return session
  return { id: createId(), lastSequence: 0, lastActive: Date.now() }
}

/** crypto.randomUUID is missing on sites without HTTPS. */
function createId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
