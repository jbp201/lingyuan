import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { GitCompareArrows } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import { threadById, toast, ui } from '../../core/app'
import { linked, type Context, type Kind } from './access'

const Manuscript = lazy(() => import('./index'))
const Sheets = lazy(() => import('../sheet-diff'))

export function CompareAction({ id, thread, kind = 'document' }: Context & { kind?: Kind }) {
  const [open, show] = useState(false)
  const Comparison = kind === 'sheet' ? Sheets : Manuscript
  function start() {
    if (ui().thread !== thread || ui().page !== 'thread' || !linked(threadById(thread), id, kind))
      return toast('请从本机原对话中选择作品。', 'alert')
    show(true)
  }
  return (
    <>
      <button type="button" className="ly-out-link" aria-haspopup="dialog" onClick={start}>
        <GitCompareArrows size={15} />
        {kind === 'sheet' ? '对照旧表' : '对照旧稿'}
      </button>
      {open && (
        <Suspense fallback={<Spinner />}>
          {createPortal(<Comparison id={id} thread={thread} close={() => show(false)} />, document.body)}
        </Suspense>
      )}
    </>
  )
}
