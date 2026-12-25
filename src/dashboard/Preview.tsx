import { useEffect, useRef } from 'react'
import type { Player } from '../player/player.ts'
import { Stage } from '../player/stage.ts'

/** A small picture of the page at another time. */
export function Preview({ player, time }: { player: Player; time: number }) {
  const container = useRef<HTMLDivElement>(null)
  const wanted = useRef(time)
  wanted.current = time

  useEffect(() => {
    const stage = new Stage(container.current!)
    let isGone = false
    let shown: number | null = null
    // One picture at a time. Whatever the pointer passed in the meantime is skipped.
    const draw = async () => {
      if (isGone) return
      const next = wanted.current
      const snapshot = next === shown ? null : await player.snapshotAt(next).catch(() => null)
      shown = next
      if (isGone) return
      if (snapshot) {
        const [x, y] = snapshot.pointer ?? []
        stage.show(snapshot)
        stage.movePointer(x === undefined || y === undefined ? null : { x, y })
      }
      requestAnimationFrame(draw)
    }
    void draw()
    return () => {
      isGone = true
      stage.destroy()
    }
  }, [player])

  return <div ref={container} className="picture" />
}
