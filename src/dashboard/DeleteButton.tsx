import { useRef, useState } from 'react'
import type { SessionDetail } from '../shared/protocol.ts'
import { api } from './api.ts'
import { Icon } from './icons.tsx'
import { navigate } from './router.tsx'
import { closeOnBackdrop } from './TestButton.tsx'

export function DeleteButton({ session }: { session: SessionDetail }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const remove = () =>
    api.remove(session.id).then(
      () => navigate('/'),
      ({ message }: Error) => setError(message),
    )

  return (
    <>
      <button
        type="button"
        className="button quiet"
        aria-label="Delete session"
        title="Delete session"
        onClick={() => dialog.current!.showModal()}
      >
        <Icon name="trash" />
      </button>
      <dialog ref={dialog} aria-labelledby="delete-title" onClick={closeOnBackdrop}>
        <div>
          <h2 id="delete-title">Delete this session?</h2>
          <p>
            Its encryption key is destroyed along with everything in the search index, so nobody can bring it back. If
            the visitor is still there, nothing more is recorded.
          </p>
          {error && <p role="alert">{error}</p>}
          <form method="dialog">
            <button className="button">Keep it</button>
            <button type="button" className="button danger" onClick={remove}>
              Delete session
            </button>
          </form>
        </div>
      </dialog>
    </>
  )
}
