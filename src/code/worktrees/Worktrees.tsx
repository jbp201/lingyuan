import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, FolderOpen, GitBranch, GitFork } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import type { RepositoryOverview } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { problem } from '../repository/History'
import type { WorktreeList, WorktreePlan } from './contracts'
import './worktrees.css'
import { TaskReviewDialog } from './return/Review'
import { takeReview } from './return/handoff'
import type { TaskReview } from './return/types'

type Props = {
  workspace: CodeWorkspace
  lease: string
  overview: RepositoryOverview
  busy: boolean
  drafts: number
  refresh: () => void
}
const format = (bytes: number) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1024 * 1024
      ? Math.ceil(bytes / 1024) + ' KiB'
      : (bytes / 1024 / 1024).toFixed(1) + ' MiB'

export function Worktrees({ workspace, lease, overview, busy, drafts, refresh }: Props) {
  const [list, show] = useState<WorktreeList>()
  const [base, baseName] = useState(overview.branch)
  const [branch, taskName] = useState('')
  const [issue, warn] = useState('')
  const [plan, review] = useState<WorktreePlan>()
  const [loading, wait] = useState(true)
  const [progress, work] = useState(false)
  const [created, remember] = useState('')
  const [expanded, expand] = useState(false)
  const [comparison, compare] = useState<TaskReview>()
  const mounted = useRef(false)
  const pending = useRef<WorktreePlan | undefined>(undefined)
  const running = useRef(false)
  const active = workspace.project?.id
  const linked = overview.worktree
  const disabled = busy || loading || progress
  const proposed = branch.trim()
  const duplicate =
    !!proposed &&
    overview.branches.some(
      (b) => b.name.normalize('NFC').toLowerCase() === proposed.normalize('NFC').toLowerCase(),
    )
  const bases = overview.branches.some((b) => b.active)
    ? overview.branches.map((b) => b.name)
    : [overview.branch, ...overview.branches.map((b) => b.name)]
  const picked = bases.includes(base) ? base : overview.branch
  useEffect(() => {
    mounted.current = true
    const pendingReturn = takeReview(workspace, lease)
    if (pendingReturn) compare(pendingReturn)
    return () => {
      mounted.current = false
      if (pending.current) void workspace.discard(pending.current).catch(() => {})
    }
  }, [workspace, lease])
  useEffect(() => {
    let valid = true
    wait(true)
    warn('')
    void workspace.repositoryWorktrees(lease).then(
      (data) => {
        if (valid) {
          show(data)
          wait(false)
        }
      },
      (e) => {
        if (valid) {
          show(undefined)
          warn(problem(e))
          wait(false)
        }
      },
    )
    return () => {
      valid = false
    }
  }, [workspace, lease, overview])
  async function perform(action: () => Promise<void>) {
    if (running.current) return
    running.current = true
    warn('')
    work(true)
    try {
      await action()
    } catch (e) {
      if (mounted.current) warn(problem(e))
    } finally {
      running.current = false
      if (mounted.current) work(false)
    }
  }
  function prepare() {
    if (!proposed || duplicate || disabled || pending.current) return
    void perform(async () => {
      const value = await workspace.prepareWorktree({ base: picked, branch: proposed }, lease)
      if (!value) return
      if (!mounted.current) {
        await workspace.discard(value)
        return
      }
      pending.current = value
      review(value)
    })
  }
  function cancel() {
    if (running.current) return
    if (pending.current) void workspace.discard(pending.current).catch(() => {})
    pending.current = undefined
    review(undefined)
    if (issue) refresh()
    warn('')
  }
  function approve() {
    const value = pending.current
    if (!value || issue || disabled) return
    void perform(async () => {
      const receipt = await workspace.applyWorktree(value)
      pending.current = undefined
      if (!mounted.current) return
      review(undefined)
      remember(receipt.folderId)
      expand(false)
      taskName('')
      refresh()
    })
  }
  function switchTo(id: string) {
    if (disabled) return
    void perform(async () => {
      await workspace.openWorktree(id, lease)
    })
  }
  const canCreate = !!overview.head && !overview.detached
  const creation = !linked && canCreate && (expanded || !list?.entries.length)
  return (
    <div className="lyw-panel">
      <div className="lyw-heading">
        <div>
          <h3>{linked ? '当前为任务工作树' : '工作树'}</h3>
          <p>
            {linked
              ? '任务分支独立提交。管理分支或同步远程，请返回原仓库。'
              : '每项任务使用独立文件夹和新分支，提交历史由同一仓库共享。'}
          </p>
        </div>
        {linked ? (
          <button
            type="button"
            className="btn"
            onClick={() => switchTo(linked.primaryId)}
            disabled={disabled}
          >
            <ArrowLeft size={15} />
            返回原仓库
          </button>
        ) : (
          canCreate &&
          !!list?.entries.length && (
            <button type="button" className="btn" onClick={() => expand(!expanded)} disabled={disabled}>
              <GitFork size={16} />
              {expanded ? '收起' : '新建工作树'}
            </button>
          )
        )}
      </div>
      {linked && (
        <p className="lyw-project">
          原仓库 · <strong>{linked.primaryName}</strong>
        </p>
      )}
      {!canCreate && !linked && <p className="lyw-note">请先在本地分支完成首次提交，再以该分支为起点。</p>}
      {!loading && list && creation && (
        <form
          className="lyw-create"
          onSubmit={(e) => {
            e.preventDefault()
            prepare()
          }}
        >
          <label>
            <span>起点分支</span>
            <select
              className="lyc-input"
              value={picked}
              onChange={(e) => baseName(e.target.value)}
              disabled={disabled}
            >
              {bases.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>新任务分支</span>
            <input
              className="lyc-input"
              aria-label="新任务分支"
              autoComplete="off"
              spellCheck={false}
              placeholder="填写分支名"
              disabled={disabled}
              value={branch}
              maxLength={240}
              onChange={(e) => taskName(e.target.value)}
            />
          </label>
          <button type="submit" className="btn primary" disabled={disabled || duplicate || !proposed}>
            {progress ? <Spinner /> : <FolderOpen size={16} />}选择空文件夹
          </button>
          <small>
            {duplicate
              ? '已有同名本地分支，请换一个名字。'
              : '请选择原项目之外的空文件夹。下一步先核对提交和目录，确认后再创建。'}
          </small>
        </form>
      )}
      {issue && !plan && (
        <p className="lyc-error" role="alert">
          {issue}
        </p>
      )}
      {loading ? (
        <Spinner />
      ) : (
        !!list?.entries.length && (
          <>
            <div className="lyw-group">已登记的工作树 · {list.entries.length}</div>
            <div className="lyw-list">
              {list.entries.map((item) => {
                const current = item.id === active
                return (
                  <div
                    key={item.id}
                    className="lyw-row"
                    data-current={current}
                    data-created={created === item.id}
                  >
                    <GitBranch size={17} />
                    <div>
                      <strong>
                        <bdi>{item.branch}</bdi>
                      </strong>
                      {created === item.id && <span>已创建</span>}
                      <p>{item.name || '文件夹待授权'}</p>
                      <small>
                        起点 <bdi>{item.base}</bdi> · <code>{item.start.slice(0, 10)}</code>
                      </small>
                      {item.status !== 'ready' && (
                        <p className="lyc-error">
                          {item.status === 'permission'
                            ? '请手动重新选择缺少授权的目录。'
                            : '目录、登记或任务分支已变化，请先核对。'}
                        </p>
                      )}
                    </div>
                    <div className="lywi-controls">
                      {(!linked || current) && (
                        <button
                          type="button"
                          className="text-btn"
                          aria-label={'查看任务差异 ' + item.branch}
                          disabled={disabled}
                          onClick={() => compare({ folderId: item.id })}
                        >
                          查看差异
                        </button>
                      )}
                      {current ? (
                        <strong>
                          <Check size={14} />
                          当前
                        </strong>
                      ) : (
                        <button
                          type="button"
                          className="btn sm"
                          aria-label={'打开工作树 ' + item.branch}
                          disabled={disabled || item.status !== 'ready'}
                          onClick={() => switchTo(item.id)}
                        >
                          打开
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )
      )}
      <p className="lyw-note">
        仅列出此资料空间内由灵元创建的工作树。一次使用一个目录，切换前请结束当前任务。各目录的草稿分别保留，返回原仓库不会删除工作树。
      </p>
      {comparison && (
        <TaskReviewDialog
          selection={comparison}
          lease={lease}
          workspace={workspace}
          drafts={drafts}
          close={() => compare(undefined)}
          refresh={refresh}
        />
      )}
      {plan && (
        <Modal
          title="确认创建工作树"
          hint={plan.source}
          extra="lyc-modal lyr-confirm lyw-confirm"
          close={cancel}
          foot={
            <>
              <button className="btn" type="button" disabled={progress} onClick={cancel}>
                {issue ? '返回' : '取消'}
              </button>
              <button
                className="btn primary"
                type="button"
                disabled={progress || !!issue}
                onClick={approve}
              >
                {progress ? <Spinner /> : <GitFork size={16} />}
                {progress ? '正在创建' : '创建工作树'}
              </button>
            </>
          }
        >
          <div className="lyr-confirm-body">
            <dl>
              <div>
                <dt>起点分支</dt>
                <dd>
                  <bdi>{plan.base}</bdi>
                </dd>
              </div>
              <div>
                <dt>固定提交</dt>
                <dd>
                  <code>{plan.start}</code>
                </dd>
              </div>
              <div>
                <dt>新分支</dt>
                <dd>
                  <strong>
                    <bdi>{plan.branch}</bdi>
                  </strong>
                </dd>
              </div>
              <div>
                <dt>新目录</dt>
                <dd>
                  <bdi>{plan.destination}</bdi>
                </dd>
              </div>
            </dl>
            <p>
              检出此提交内的 {plan.files.toLocaleString('zh-CN')} 个文件，文件内容合计约{' '}
              {format(plan.bytes)}。新目录会登记在原仓库，单独保存工作文件和暂存区。
            </p>
            <p className="lyr-carry">
              原目录的暂存、未提交修改、未跟踪文件及草稿留在原处。
              {drafts > 0
                ? '当前有 ' + drafts + ' 份未保存的草稿。'
                : plan.localChanges
                  ? '检测到原目录有本地变更。'
                  : ''}
            </p>
            <p>仅在本机创建。不会自动切换目录、联网或运行项目脚本。</p>
            {issue && (
              <p className="lyc-error" role="alert">
                {issue}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
