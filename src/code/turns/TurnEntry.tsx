import { lazy, Suspense, useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronRight, FileDiff } from 'lucide-react'
import { scope } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import { useCode } from '../../core/workspace'
import { Spinner } from '../../ui/primitives'
import './entry.css'

const Review = lazy(() => import('./TurnReview'))
const none = () => () => {}
type Props = { entry: ChatEntry; thread: Thread }

/** Passive message rendering only consults the already-open workspace.
 * Opening a saved project or reading its vault needs a click on this row. */
export function TurnEntry({ entry, thread }: Props) {
  if (thread.origin || entry.role !== 'assistant') return null
  const edits =
    entry.steps?.filter(
      (s) =>
        s.name === 'edit_files' &&
        (s.status === 'success' ||
          s.interrupted === 'running' ||
          (s.decision === 'allowed' && (s.status === 'error' || s.status === 'cancelled'))),
    ) ?? []
  if (
    !edits.length &&
    !(
      thread.workspace &&
      (entry.outputs?.length || /\x60{3}|~{3}|^\s*<(?:svg|html|\?xml|!doctype)/i.test(entry.text))
    )
  )
    return null
  return <Receipt entry={entry} thread={thread} count={edits.length} />
}

function Receipt({ thread, entry, count }: Props & { count: number }) {
  const [open, show] = useState(false)
  const folder = thread.workspace
  const active = useCode((s) => s.workspace)
  const history = useSyncExternalStore(active?.subscribe ?? none, () => {
    if (active && folder && active.project?.id === folder.id) return active.getState().history
  })
  const rows = useMemo(() => history?.filter((c) => c.runId === entry.id) ?? [], [entry.id, history])
  const references = useMemo(
    () =>
      entry.steps?.flatMap((step) =>
        step.name === 'edit_files' && step.status === 'success' && typeof step.reference === 'string'
          ? [step.reference]
          : [],
      ) ?? [],
    [entry.steps],
  )
  // Manual delivery writes have no engine-issued edit receipt. If a project
  // is closed, offer a neutral lookup, never assert these files were saved.
  const lookup = !rows.length && !count
  if (!open && lookup && (!entry.outputs?.length || history || !folder)) return null
  const paths = new Set<string>(),
    remaining = new Set<string>()
  for (const row of rows)
    for (const path of row.paths) {
      paths.add(path)
      if (!row.undone && !row.undonePaths?.includes(path)) remaining.add(path)
    }
  const prefix = paths.size ? '本轮项目变更 · ' + paths.size + ' 个文件' : '查看本轮项目记录'
  const partial = rows.some((r) => r.pending)
  const done = paths.size - remaining.size
  const hint = partial
    ? '有待核对的写入'
    : rows.length
      ? rows.length + ' 批写入' + (done ? ' · 已退回 ' + done + ' 项' : '')
      : '核对本机历史'
  return (
    <>
      {lookup ? (
        <button
          type="button"
          className="text-btn lyc-turn-probe"
          aria-haspopup="dialog"
          onClick={() => show(true)}
        >
          <FileDiff size={15} />
          核对本机项目记录
        </button>
      ) : (
        <button type="button" className="lyc-turn-entry" aria-haspopup="dialog" onClick={() => show(true)}>
          <FileDiff size={19} />
          <span>
            <strong>{prefix}</strong>
            <small>
              {folder?.name || '请先关联原项目'} · {hint}
            </small>
          </span>
          <span>
            {paths.size ? '查看差异' : '查记录'}
            <ChevronRight size={15} />
          </span>
        </button>
      )}
      {open && (
        <Suspense fallback={<Spinner />}>
          <Review
            key={entry.id + '-' + (folder?.id ?? '')}
            owner={scope()}
            runId={entry.id}
            threadId={thread.id}
            folder={folder}
            references={references}
            close={() => show(false)}
          />
        </Suspense>
      )}
    </>
  )
}
