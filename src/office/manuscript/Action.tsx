import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { GitCompareArrows } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import { threadById, toast, ui } from '../../core/app'
import { linked, type Context } from './access'

const Comparison = lazy(() => import('./index'))

export function CompareAction({ id, thread }: Context) {
  const [open, show] = useState(false)
  function start() {
    if (ui().thread !== thread || ui().page !== 'thread' || !linked(threadById(thread), id, 'document'))
      return toast('请从本机原对话中选择文稿。', 'alert')
    show(true)
  }
  return (
    <>
      <button type="button" className="ly-out-link" aria-haspopup="dialog" onClick={start}>
        <GitCompareArrows size={15} />
        对照旧稿
      </button>
      {open && (
        <Suspense fallback={<Spinner />}>
          {createPortal(<Comparison id={id} thread={thread} close={() => show(false)} />, document.body)}
        </Suspense>
      )}
    </>
  )
}
