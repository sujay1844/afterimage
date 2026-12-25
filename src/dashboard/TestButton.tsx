import { useRef, useState } from 'react'
import type { Marker, SessionDetail } from '../shared/protocol.ts'
import { api } from './api.ts'
import { Icon } from './icons.tsx'

export function TestButton({ session }: { session: SessionDetail }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [code, setCode] = useState('')
  const [isCopied, setIsCopied] = useState(false)

  const open = async () => {
    dialog.current!.showModal()
    setIsCopied(false)
    setCode(await api.test(session.id).catch(({ message }: Error) => `// The test could not be written: ${message}`))
  }
  const copy = async () => {
    await navigator.clipboard.writeText(code)
    setIsCopied(true)
  }

  return (
    <>
      <button type="button" className="button primary" onClick={open}>
        <Icon name="code" /> Turn into a test
      </button>
      <dialog ref={dialog} className="test" aria-labelledby="test-title" onClick={closeOnBackdrop}>
        <div>
          <header>
            <div>
              <h2 id="test-title">Playwright test</h2>
              <p>Does what this visitor did. It fails for as long as the page breaks, and passes once it is fixed.</p>
            </div>
            <button type="button" className="button primary" onClick={copy}>
              <Icon name="copy" /> {isCopied ? 'Copied' : 'Copy'}
            </button>
            <form method="dialog">
              <button className="button">Close</button>
            </form>
          </header>
          <pre tabIndex={0}>
            <code>{code}</code>
          </pre>
        </div>
      </dialog>
    </>
  )
}

/** What the test checks for. Without any of it, there is nothing the test could catch. */
export function isReproducible({ kind, label }: Marker): boolean {
  return kind === 'error' || (kind === 'request' && / 5\d\d$/.test(label))
}

export function closeOnBackdrop({ target, currentTarget }: { target: EventTarget; currentTarget: HTMLDialogElement }): void {
  if (target === currentTarget) currentTarget.close()
}
