import { useRef, useState } from 'react'
import { ArrowRight, FolderOpen, GitFork } from 'lucide-react'
import { safeError } from '../../core/app'
import { Spinner, errorCaption } from '../../ui/primitives'
import { gitConsent, type GitCard } from '../repository/agent/gate'
import type { WorktreePlan } from './contracts'

/** The assistant proposes branch names. The only source of a destination is
 * the local directory picker, after a person presses the select button. */
export function TaskFolder({
  card,
  resolve,
}: {
  card: GitCard
  resolve: (allow: boolean, note?: string) => void
}) {
  const { operation, workspace } = card
  const [selected, select] = useState<WorktreePlan | undefined>(
    operation.tag === 'worktree' ? operation.target : undefined,
  )
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const dismissed = useRef(false)
  if (operation.tag !== 'worktree') return null
  const { intent, plan } = operation
  const choose = async () => {
    if (!card.valid() || busy || operation.tag !== 'worktree') return
    report('')
    wait(true)
    try {
      const previous = operation.target
      operation.target = undefined
      select(undefined)
      if (previous) await workspace.discard(previous)
      if (!card.valid()) return
      const result = await workspace.prepareWorktree(intent, plan.lease)
      if (!result) return
      if (
        !card.valid() ||
        dismissed.current ||
        result.start !== operation.start ||
        result.branch !== intent.branch ||
        result.base !== intent.base
      ) {
        await workspace.discard(result)
        throw Error('起点提交或项目已变化，请重新发起操作。')
      }
      operation.target = result
      select(result)
    } catch (e) {
      report(safeError(e))
    } finally {
      wait(false)
    }
  }
  const approve = () => {
    try {
      gitConsent(card)
      resolve(true)
    } catch (e) {
      report(safeError(e))
    }
  }
  return (
    <section className="approval ly-git-request" aria-label="确认新建工作树">
      <header>
        <GitFork size={16} />
        <strong>新建工作树</strong>
      </header>
      <div className="ly-tree-branch">
        <bdi>{intent.base}</bdi>
        <code>{operation.start.slice(0, 10)}</code>
        <ArrowRight size={14} />
        <bdi>{intent.branch}</bdi>
      </div>
      {selected ? (
        <>
          <div className="ly-tree-target">
            <bdi>{selected.destination}</bdi>
            <small>
              {selected.files} 个文件 · {(selected.bytes / 1048576).toFixed(2)} MiB
            </small>
          </div>
          <p>仅复制起点提交里的文件。原目录的暂存内容、未提交修改和草稿保留在原处。</p>
        </>
      ) : (
        <p>请为任务选择项目外的空文件夹。下一步核对后才会创建。</p>
      )}
      {errorCaption(error)}
      <div className="row end wrap">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            dismissed.current = true
            resolve(false)
          }}
        >
          拒绝
        </button>
        {selected && (
          <button type="button" className="text-btn" disabled={busy} onClick={() => void choose()}>
            更换位置
          </button>
        )}
        {selected ? (
          <button className="btn primary" disabled={busy} onClick={approve}>
            创建工作树
          </button>
        ) : (
          <button className="btn primary" disabled={busy} onClick={() => void choose()}>
            {busy ? <Spinner /> : <FolderOpen size={15} />}选择空文件夹
          </button>
        )}
      </div>
    </section>
  )
}
