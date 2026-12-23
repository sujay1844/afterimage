import type { Mirror } from './mirror'
import type { SerializedDocument } from './types'

/** Serializes a live document into a JSON-safe tree and registers every node in the mirror. */
export function snapshot(source: Document, mirror: Mirror): SerializedDocument {
  throw new Error('TODO: snapshot')
}
