import type { Mirror } from './mirror'
import type { SerializedDocument } from './types'

/** Replaces the target document's contents with the snapshot, registering nodes under their original ids. */
export function rebuild(serialized: SerializedDocument, target: Document, mirror: Mirror): void {
  throw new Error('TODO: rebuild')
}
