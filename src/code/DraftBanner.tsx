import { useCallback, useRef, useState } from 'react'
import { CheckCheck, RotateCcw, RotateCw, X } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { dirty, type CodeWorkspace, type CodeState } from './workspace'
import type { Review } from './Review'

export function useBatchReview(workspace: CodeWorkspace, review: (input: Review) => void) {
  const [busy, working] = useState(false)
  const pending = useRef(false)
  const reviewFiles = useCallback(async () => {
    const { draftBatch: batch, tabs, project } = workspace.getState()
    if (!batch || pending.current) return
    pending.current = true
    working(true)
    try {
      const plan = await workspace.prepareBatch()
      if (workspace.getState().draftBatch !== batch || workspace.getState().tabs !== tabs) {
        await workspace.discard(plan)
        throw new Error('相关文件已更新，请重新审阅。')
      }
      review({ plan, editor: true, batch: batch.kind })
    } catch (error) {
      if (project === workspace.project) workspace.notice(error)
    } finally {
      working(false)
      pending.current = false
    }
  }, [workspace, review])
  return { busy, reviewFiles }
}
export function DraftBanner({
  workspace,
  state,
  busy,
  reviewFiles,
}: {
  workspace: CodeWorkspace
  state: CodeState
} & ReturnType<typeof useBatchReview>) {
  const batch = state.draftBatch
  const kind = (batch ?? state.undoneBatch)?.kind
  const label = kind === 'restore' ? '恢复' : kind === 'replace' ? '替换' : '重命名'
  const waiting = busy || state.writing || state.running
  if (!batch)
    return state.undoneBatch ? (
      <div className="lyc-draft-banner lyc-redo-banner" role="status">
        <div>
          <strong title={state.undoneBatch.title}>已撤销{state.undoneBatch.title}</strong>
        </div>
        <button
          className="lyc-button"
          disabled={waiting}
          onClick={() => void workspace.redoBatch().catch((reason) => workspace.notice(reason))}
        >
          <RotateCw />
          重做{label}
        </button>
        <IconButton icon={X} label="结束本次重做" onClick={() => workspace.forgetBatch()} size={15} />
      </div>
    ) : null
  const canRevert = workspace.canRevertBatch()
  const unsaved = state.tabs.filter(
    (tab) => dirty(tab) && batch.entries.some((row) => row.next.path === tab.path),
  ).length
  return (
    <div className="lyc-draft-banner" role="status">
      <div>
        <strong title={batch.title}>{batch.title}</strong>
        <span>
          {batch.entries.length} 个文件 · {batch.count} {batch.kind === 'restore' ? '个片段' : '处'} ·{' '}
          {unsaved ? '草稿未写入' : '与已保存版本一致'}
        </span>
        {!canRevert && <small>草稿有后续编辑，已停用整批撤销。</small>}
      </div>
      <button
        className="lyc-button"
        disabled={waiting || !canRevert}
        onClick={() => {
          try {
            workspace.revertBatch()
          } catch (e) {
            workspace.notice(e)
          }
        }}
      >
        <RotateCcw />
        撤销{label}
      </button>
      <button
        className="lyc-button lyc-primary"
        disabled={waiting || !unsaved}
        onClick={() => void reviewFiles()}
      >
        <CheckCheck />
        审阅并保存
      </button>
      <IconButton
        icon={X}
        label={'保留草稿并结束本次' + label}
        disabled={waiting}
        onClick={() => workspace.forgetBatch()}
        size={15}
      />
    </div>
  )
}
