/** Two-way lookup between live DOM nodes and their recording ids. */
export class Mirror {
  getId(node: Node): number | undefined {
    throw new Error('TODO: Mirror.getId')
  }

  getNode(id: number): Node | undefined {
    throw new Error('TODO: Mirror.getNode')
  }

  set(node: Node, id: number): void {
    throw new Error('TODO: Mirror.set')
  }
}
