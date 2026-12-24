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
