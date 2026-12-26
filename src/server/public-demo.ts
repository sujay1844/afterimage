import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { Budget } from './budget.ts'
import { EVERYONE } from './storage/session-store.ts'

const MINUTE = 60_000
const MB = 1024 * 1024
const COOKIE_AGE = 7 * 24 * 60 * 60
const VISITOR = /^[0-9a-f]{32}$/
/** Owner of visits from browsers without our cookie. Only the admin sees them. */
const NOBODY = 'nobody'

export type PublicDemoOptions = {
  adminPassword: string
  /** Where the proxy in front of us puts the visitor's address. */
  addressHeader?: string
}

/** Lets anyone on the internet in. They see the samples and their own visits, and can only use so much. */
export class PublicDemo {
  /** The demo shop sends far less. */
  readonly maxBatchBytes = MB
  private readonly options: PublicDemoOptions
  private readonly requests = new Budget(600, MINUTE)
  private readonly uploads = new Budget(3 * MB, 10 * MINUTE)
  /** Open visits are kept in memory, and take up about seven times this much. */
  private readonly allUploads = new Budget(12 * MB, 10 * MINUTE)

  constructor(options: PublicDemoOptions) {
    this.options = options
  }

  admits(request: IncomingMessage): boolean {
    return this.requests.spend(this.addressOf(request))
  }

  admitsUpload(request: IncomingMessage, bytes: number): boolean {
    return this.uploads.spend(this.addressOf(request), bytes) && this.allUploads.spend('all', bytes)
  }

  isAdmin({ headers }: IncomingMessage): boolean {
    const [scheme, credentials = ''] = headers.authorization?.split(' ') ?? []
    if (scheme !== 'Basic') return false
    return this.isPassword(Buffer.from(credentials, 'base64').toString().replace(/^[^:]*:/, ''))
  }

  /** Whose visits to show, besides the samples. Null means all of them. */
  viewerOf(request: IncomingMessage): string | null {
    return this.isAdmin(request) ? null : (visitorOf(request) ?? '')
  }

  /** The script that makes the samples has the password as its cookie. */
  ownerOf(request: IncomingMessage): string {
    if (this.isPassword(cookieOf(request))) return EVERYONE
    return visitorOf(request) ?? NOBODY
  }

  /** The cookie for someone who has none yet. */
  newCookie(request: IncomingMessage): string | null {
    if (cookieOf(request)) return null
    const visitor = randomBytes(16).toString('hex')
    return `visitor=${visitor}; Path=/; Max-Age=${COOKIE_AGE}; HttpOnly; Secure; SameSite=Lax`
  }

  private addressOf({ headers, socket }: IncomingMessage): string {
    const { addressHeader } = this.options
    return String((addressHeader && headers[addressHeader]) ?? socket.remoteAddress)
  }

  private isPassword(value: string): boolean {
    return timingSafeEqual(hash(value), hash(this.options.adminPassword))
  }
}

function cookieOf({ headers }: IncomingMessage): string {
  return headers.cookie?.match(/(?:^|; )visitor=([^;]*)/)?.[1] ?? ''
}

function visitorOf(request: IncomingMessage): string | null {
  const cookie = cookieOf(request)
  return VISITOR.test(cookie) ? cookie : null
}

const hash = (value: string) => createHash('sha256').update(value).digest()
