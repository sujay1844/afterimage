/** Two-way lookup between live DOM nodes and their recording ids. */
export class Mirror {
  private ids = new WeakMap<Node, number>()
  private nodes = new Map<number, Node>()
  private nextId = 1

  getId(node: Node): number | undefined {
    return this.ids.get(node)
  }

  getNode(id: number): Node | undefined {
    return this.nodes.get(id)
  }

  /** Returns the node's id, assigning the next free one if the node is new. */
  ensureId(node: Node): number {
    const existing = this.getId(node)
    if (existing !== undefined) return existing

    const id = this.nextId
    this.set(node, id)
    return id
  }

  set(node: Node, id: number): void {
    this.ids.set(node, id)
    this.nodes.set(id, node)
    this.nextId = Math.max(this.nextId, id + 1)
  }
}
