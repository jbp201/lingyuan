import { lazy, Suspense, useState } from 'react'
import { ArrowRight, Clock3, RotateCcw, Undo2, X } from 'lucide-react'
import { newest, openThread, patchThread, scope, threadById, toast, when } from '../core/app'
import { useTasks } from '../ui/useTasks'
import { Modal, IconButton, Spinner } from '../ui/primitives'
import { recoveryItem } from './model'
import './recovery.css'

const ContinueTask = lazy(() => import('../ui/ContinueTask'))

/** A single row when recovery is available. The task history remains
 * accessible even after dismissing a reminder. No implicit model call. */
export default function RecoveryShelf({ project, folder }: { project?: string; folder?: string }) {
  const [owner] = useState(scope)
  const [open, set] = useState(false)
  const [limit, more] = useState(12)
  const [last, record] = useState<{ id: string; key: string }>()
  const threads = useTasks()
  if (owner !== scope()) return null
  const items = newest(
    threads.filter((t) => (!project || t.project === project) && (!folder || t.workspace?.id === folder)),
  ).flatMap((t) => {
    const next = recoveryItem(t)
    return next ? [next] : []
  })
  if (!items.length && !last) return null
  const checked = items.filter((row) => row.check).length
  const close = () => {
    set(false)
    record(undefined)
    more(12)
  }
  function visit(id: string, key: string) {
    const t = threadById(id)
    if (scope() !== owner || !t || recoveryItem(t)?.key !== key) return
    const row = recoveryItem(t)!
    close()
    openThread(id, row.answer?.role === 'assistant' ? row.answer.id : undefined)
  }
  function dismiss(id: string, key: string) {
    const t = threadById(id)
    if (owner !== scope() || !t || recoveryItem(t)?.key !== key) return
    record({ id, key })
    patchThread(id, () => ({ recoveryDismissed: key }))
  }
  function undo() {
    if (!last || scope() !== owner) return
    const t = threadById(last.id)
    if (t && !t.origin && t.recoveryDismissed === last.key)
      patchThread(last.id, () => ({ recoveryDismissed: undefined }))
    else toast('原任务已变化。')
    record(undefined)
  }
  return (
    <>
      {!!items.length && (
        <button
          type="button"
          className="ly-remind-closed"
          onClick={() => set(true)}
          aria-label={'上次中断 · ' + items.length + ' 条'}
        >
          <RotateCcw size={17} />
          <span>
            上次中断 <b>{items.length}</b>
          </span>
          {!!checked && <small>{checked} 条需核对执行状态</small>}
          <span>
            查看
            <ArrowRight size={14} />
          </span>
        </button>
      )}
      {open && (
        <Modal
          title="上次中断"
          hint="任务保留在原对话中，尚未重新发送。"
          close={close}
          extra="ly-recovery-sheet"
        >
          {last && (
            <div role="status" className="ly-recovery-undo">
              <span>已收起提醒，原记录保留。</span>
              <button type="button" className="text-btn" onClick={undo}>
                <Undo2 size={15} />
                撤销
              </button>
            </div>
          )}
          {items.slice(0, limit).map(({ thread: t, answer, queue, request, key, check, lines }) => {
            const canReview =
              answer?.role === 'assistant' &&
              !!request &&
              !queue &&
              !request.sentBy &&
              !request.origin &&
              !request.windowTask &&
              !answer.windowTask &&
              !answer.consultOnly &&
              !answer.planStep &&
              !request.writing &&
              !request.onlyReply
            return (
              <section key={t.id + key} className="ly-recovery-row" aria-label={t.title}>
                <header>
                  <button type="button" className="ly-recovery-title" onClick={() => visit(t.id, key)}>
                    {t.title}
                  </button>
                  <IconButton
                    label={'收起提醒 · ' + t.title}
                    icon={X}
                    size={15}
                    onClick={() => dismiss(t.id, key)}
                  />
                </header>
                <small>
                  <Clock3 size={13} />
                  {when(answer?.at || t.updated)}
                  {t.workspace ? ' · ' + t.workspace.name : ''}
                </small>
                <p data-attention={check}>{lines.join(' · ')}</p>
                <footer>
                  {canReview && (
                    <Suspense fallback={<Spinner />}>
                      <ContinueTask thread={t} answer={answer} inline fromShelf={close} />
                    </Suspense>
                  )}
                  <button type="button" className="text-btn" onClick={() => visit(t.id, key)}>
                    {queue ? '查看待发队列' : '回到对话'}
                    <ArrowRight size={14} />
                  </button>
                </footer>
              </section>
            )
          })}
          {items.length > limit && (
            <button type="button" className="text-btn" onClick={() => more(limit + 12)}>
              还有 {items.length - limit} 条
            </button>
          )}
        </Modal>
      )}
    </>
  )
}
