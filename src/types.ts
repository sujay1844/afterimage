export type SerializedDocument = {
  type: 'document'
  id: number
  childNodes: SerializedChild[]
}

export type SerializedDoctype = {
  type: 'doctype'
  id: number
  name: string
  publicId: string
  systemId: string
}

/** Current values that live in DOM properties and never show up in attributes. */
export type ElementState = {
  value?: string
  checked?: boolean
  selected?: boolean
}

export type SerializedElement = {
  type: 'element'
  id: number
  tagName: string
  /** Set only for non-HTML elements such as SVG. */
  namespace?: string
  attributes: Record<string, string>
  childNodes: SerializedChild[]
  state?: ElementState
  /** Rules of a linked stylesheet, or of a <style> whose text no longer describes them. */
  css?: string
}

export type SerializedText = {
  type: 'text'
  id: number
  text: string
}

export type SerializedComment = {
  type: 'comment'
  id: number
  text: string
}

export type SerializedChild = SerializedDoctype | SerializedElement | SerializedText | SerializedComment

export type SerializedNode = SerializedDocument | SerializedChild

/** The net effect of a batch of DOM changes, applied in the order of these fields. */
export type DomChanges = {
  /** Every known node that was removed or moved. */
  removes: number[]
  /** A number moves a node the player already has, anything else is a new subtree. */
  adds: { parentId: number; nextId: number | null; node: SerializedChild | number }[]
  /** null means the attribute was removed. */
  attributes: { id: number; values: Record<string, string | null> }[]
  texts: { id: number; text: string }[]
  /** Full contents of stylesheets that changed or finished loading. */
  styles: { id: number; css: string }[]
}

export type EventData =
  | { type: 'snapshot'; snapshot: SerializedDocument; width: number; height: number }
  | ({ type: 'mutation' } & DomChanges)
  | { type: 'input'; id: number; state: ElementState }
  /** Inserts a CSS rule, or deletes the one at this index when rule is null. */
  | { type: 'rule'; id: number; index: number; rule: string | null }
  | { type: 'scroll'; id: number; x: number; y: number }
  /** Each point is x, y and its age in milliseconds when the event was sent. */
  | { type: 'mouse'; points: [x: number, y: number, age: number][] }
  | { type: 'click'; id: number; x: number; y: number }
  | { type: 'resize'; width: number; height: number }

export type RecordedEvent = EventData & { timestamp: number }
