export type SerializedDocument = {
  type: 'document'
  id: number
  childNodes: SerializedNode[]
}

export type SerializedDoctype = {
  type: 'doctype'
  id: number
  name: string
  publicId: string
  systemId: string
}

export type SerializedElement = {
  type: 'element'
  id: number
  tagName: string
  attributes: Record<string, string>
  childNodes: SerializedNode[]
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

export type SerializedNode =
  | SerializedDocument
  | SerializedDoctype
  | SerializedElement
  | SerializedText
  | SerializedComment
