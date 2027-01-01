import { lazy, Suspense, useMemo, useState, useSyncExternalStore } from 'react'
import type { Checkpoint, WriteStats } from '../contracts'
import { chooseFiles } from '../../writing/state'
import { PanelRightOpen, ChevronRight, FileDiff, FilePlus2, FilePenLine } from 'lucide-react'
import { openThread, scope, ui } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import { useCode } from '../../core/workspace'
import { Spinner } from '../../ui/primitives'
import { CheckStatus } from '../after-edit/CheckStatus'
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

function FileRows({
  threadId,
  rows,
  open,
  complete,
}: {
  threadId: string
  rows: Checkpoint[]
  open: (path: string) => void
  complete: boolean
}) {
  const [expanded, expand] = useState(false)
  const files = new Map<
    string,
    { batches: number; returned: number; stats?: WriteStats; pending: boolean }
  >()
  for (const row of rows) {
    for (const [i, path] of row.paths.entries()) {
      const prior = files.get(path)
      const returned = !!row.undone || !!row.undonePaths?.includes(path)
      files.set(path, {
        batches: (prior?.batches ?? 0) + 1,
        returned: (prior?.returned ?? 0) + Number(returned),
        stats: row.stats?.[i],
        pending: !!(prior?.pending || row.pending),
      })
    }
  }
  if (!files.size) return null
  return (
    <div className="lyc-change-files">
      {[...files.entries()].slice(0, expanded ? files.size : 4).map(([path, row]) => {
        const { batches, returned, stats, pending } = row
        const measured = complete && batches === 1 && !returned && !pending
        const added = measured ? stats?.added : undefined
        const removed = measured ? stats?.removed : undefined
        const created = measured && stats?.created
        const Icon = created ? FilePlus2 : FilePenLine
        const info = pending
          ? '待核对'
          : returned === batches
            ? '已退回'
            : returned
              ? '部分退回'
              : batches > 1
                ? batches + ' 批修改'
                : created
                  ? '新增'
                  : added === undefined
                    ? '查看'
                    : ''
        return (
          <div className="lyc-change-row" key={path}>
            <button
              type="button"
              aria-label={'查看文件差异 ' + path}
              title={path}
              onClick={() => open(path)}
              aria-haspopup="dialog"
            >
              <Icon size={15} />
              <bdi dir="ltr">{path}</bdi>
              {info && <small>{info}</small>}
              {added !== undefined && removed !== undefined && (
                <span
                  className="lyc-change-tally"
                  aria-label={'增加 ' + added + ' 行，删除 ' + removed + ' 行'}
                >
                  <span>+{added}</span>
                  <span>−{removed}</span>
                </span>
              )}
              <ChevronRight size={14} />
            </button>
            {!pending && returned !== batches && (
              <button
                type="button"
                className="lyc-change-file-open"
                aria-label={'打开当前文件 ' + path}
                title="在侧栏查看当前文件"
                onClick={() => {
                  if (ui().page === 'code') openThread(threadId)
                  if (ui().thread === threadId && ui().page === 'thread') chooseFiles(threadId, path)
                }}
              >
                <PanelRightOpen size={15} />
              </button>
            )}
          </div>
        )
      })}
      {files.size > 4 && (
        <button
          type="button"
          className="lyc-change-all"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? '收起' : '其余 ' + (files.size - 4) + ' 个文件'}
        </button>
      )}
    </div>
  )
}
function Receipt({ thread, entry, count }: Props & { count: number }) {
  const [open, show] = useState(false)
  const [initialPath, focus] = useState<string>()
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
  const complete =
    references.every((id) => rows.some((row) => row.id === id)) &&
    rows.every((row) => !row.priorInRun || rows.some((prev) => prev.id === row.priorInRun))
  const prefix = paths.size
    ? (complete ? '本轮项目变更 · ' : '保留的变更 · ') + paths.size + ' 个文件'
    : '查看本轮项目记录'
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
        <div className="lyc-change-card">
          <button
            type="button"
            className="lyc-turn-entry"
            aria-haspopup="dialog"
            onClick={() => show(true)}
          >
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
          <FileRows
            threadId={thread.id}
            rows={rows}
            complete={complete}
            open={(path) => {
              focus(path)
              show(true)
            }}
          />
          {!!rows.length && <CheckStatus entry={entry} thread={thread} rows={rows} />}
        </div>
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
            initialPath={initialPath}
            close={() => {
              show(false)
              focus(undefined)
            }}
          />
        </Suspense>
      )}
    </>
  )
}
