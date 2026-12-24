export type SerializedDocument = {
  type: 'document'
  id: number
  childNodes: SerializedChild[]
  /** Ids of the constructed stylesheets in adoptedStyleSheets. */
  adopted?: number[]
}

export type SerializedShadow = {
  type: 'shadow'
  id: number
  childNodes: SerializedChild[]
  adopted?: number[]
}

/** A tree of its own, attached to an element: a shadow root, or the document inside an iframe. */
export type SerializedRoot = SerializedDocument | SerializedShadow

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
  /** On an option. On a select, false means that none of its options is selected. */
  selected?: boolean
  /** Whether a dialog or popover is shown above everything else. */
  layer?: 'modal' | 'popover' | null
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
  root?: SerializedRoot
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

export type SerializedNode = SerializedRoot | SerializedChild

export type ConstructedSheet = { id: number; css: string }

/** The net effect of a batch of DOM changes, applied in the order of these fields. Empty fields are left out. */
export type DomChanges = {
  /** Constructed stylesheets that are new or have been replaced. */
  sheets?: ConstructedSheet[]
  /** Every known node that was removed or moved. */
  removes?: number[]
  /** A number moves a node the player already has, anything else is a new subtree. */
  adds?: { parentId: number; nextId: number | null; node: SerializedChild | number }[]
  /** Shadow roots attached to, and documents loaded into, elements the player already has. */
  roots?: { hostId: number; root: SerializedRoot }[]
  /** null means the attribute was removed. */
  attributes?: { id: number; values: Record<string, string | null> }[]
  texts?: { id: number; text: string }[]
  /** Full contents of stylesheets that changed or finished loading. */
  styles?: { id: number; css: string }[]
  adopted?: { rootId: number; sheetIds: number[] }[]
}

export type PageSnapshot = {
  document: SerializedDocument
  sheets: ConstructedSheet[]
  width: number
  height: number
  /** Scroll offsets by node id, for everything that is not at the top. */
  scroll: Record<number, [x: number, y: number]>
  /** The focused element. */
  focus?: number
  /** Where the cursor is, if that is known. */
  pointer?: [x: number, y: number]
}

/** Events that change what the page looks like. */
export type PageEvent =
  | ({ type: 'snapshot' } & PageSnapshot)
  | ({ type: 'mutation' } & DomChanges)
  /** byUser is missing when the page's own code changed the field. */
  | { type: 'input'; id: number; state: ElementState; byUser?: true }
  /** Inserts a CSS rule, or deletes the one at this index when rule is null. */
  | { type: 'rule'; id: number; index: number; rule: string | null }
  | { type: 'scroll'; id: number; x: number; y: number }
  | { type: 'resize'; width: number; height: number }

/** Events about what the user did. */
export type UserEvent =
  /** Each point is x, y and its age in milliseconds when the event was sent. */
  | { type: 'mouse'; points: [x: number, y: number, age: number][] }
  /** byPage is set when the page's own code called click(). */
  | { type: 'click'; id: number; x: number; y: number; byPage?: true }
  | { type: 'focus'; id: number | null }
  | { type: 'key'; id: number; key: string }

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error'

/** Events about what the page's code did. */
export type PageSignal =
  /** back is how many pages the user went back in the history of the tab to get here. */
  | { type: 'navigate'; url: string; title: string; back?: number }
  | { type: 'console'; level: ConsoleLevel; text: string }
  | { type: 'error'; message: string; stack?: string }
  /** Status 0 means the request never got a response. */
  | { type: 'request'; method: string; url: string; status: number; duration: number }

export type EventData = PageEvent | UserEvent | PageSignal

export type RecordedEvent = EventData & { timestamp: number }

export type SnapshotEvent = Extract<RecordedEvent, { type: 'snapshot' }>
