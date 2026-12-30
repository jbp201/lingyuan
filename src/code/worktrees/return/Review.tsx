import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  RefreshCw,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../../../ui/primitives'
import { CompareModal, type Comparison } from '../../DiffView'
import { FileRows, problem } from '../../repository/History'
import type { CodeWorkspace } from '../../workspace'
import { reviewAtHome } from './handoff'
import {
  returnPageSize,
  type CommitPage,
  type TaskReview,
  type WorktreeComparison,
  type WorktreeMerged,
} from './types'
import './return.css'

type Props = {
  workspace: CodeWorkspace
  lease: string
  selection: TaskReview
  drafts: number
  close: () => void
  refresh: () => void
}
const short = (value: string | null) => value?.slice(0, 12) ?? '未找到'
const title = { pending: '待合入范围', separate: '共同祖先以来', created: '工作树创建以来' }
function Branches({ plan }: { plan: WorktreeComparison }) {
  return (
    <>
      <div className="lywi-refs">
        <div>
          <GitBranch size={16} />
          <span>任务分支</span>
          <bdi>{plan.branch}</bdi>
          <code title={plan.taskHead}>{short(plan.taskHead)}</code>
        </div>
        <div>
          <GitMerge size={16} />
          <span>合入目标</span>
          <bdi>{plan.base}</bdi>
          <code title={plan.targetHead ?? undefined}>{short(plan.targetHead)}</code>
        </div>
      </div>
      <details className="lywi-ref-detail">
        <summary>
          {title[plan.range]} ·{' '}
          <code>
            {short(plan.from)} → {short(plan.taskHead)}
          </code>
        </summary>
        <dl>
          <div>
            <dt>登记起点</dt>
            <dd>{plan.start}</dd>
          </div>
          <div>
            <dt>原仓库当前分支</dt>
            <dd>{plan.currentBranch ?? '游离提交'}</dd>
          </div>
          <div>
            <dt>对照起点</dt>
            <dd>{plan.from}</dd>
          </div>
          <div>
            <dt>任务提交</dt>
            <dd>{plan.taskHead}</dd>
          </div>
          <div>
            <dt>目标当前提交</dt>
            <dd>{plan.targetHead ?? '目标分支不存在'}</dd>
          </div>
        </dl>
      </details>
    </>
  )
}
function Changes({
  plan,
  commits,
  busy,
  move,
  compare,
}: {
  plan: WorktreeComparison
  commits: CommitPage
  busy: boolean
  move: (offset: number) => void
  compare: (path: string) => void
}) {
  const [query, filter] = useState('')
  const recent = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (recent.current) recent.current.scrollTop = 0
  }, [commits])
  const selected = plan.files.filter((file) => file.path.toLowerCase().includes(query.trim().toLowerCase()))
  const count = (kind: string) => plan.files.filter((file) => file.status === kind).length
  const { offset, items } = commits
  return (
    <div className="lywi-changes">
      <section>
        <div className="lywi-caption">
          <strong>提交 · {plan.count}</strong>
          {plan.count > returnPageSize && (
            <div className="lywi-pages">
              <IconButton
                label="较新的提交"
                icon={ChevronLeft}
                size={15}
                disabled={busy || !offset}
                onClick={() => move(offset - returnPageSize)}
              />
              <small>
                {offset / returnPageSize + 1}/{Math.ceil(plan.count / returnPageSize)}
              </small>
              <IconButton
                label="更早的提交"
                icon={ChevronRight}
                size={15}
                disabled={busy || offset + items.length >= plan.count}
                onClick={() => move(offset + items.length)}
              />
            </div>
          )}
        </div>
        <div className="lywi-commits" ref={recent}>
          {items.map((item) => (
            <details key={item.head}>
              <summary>
                <GitCommitHorizontal size={16} />
                <span>{item.subject}</span>
                <code>{short(item.head)}</code>
              </summary>
              <code>{item.head}</code>
            </details>
          ))}
          {!plan.count && <p>没有要对照的提交。</p>}
        </div>
      </section>
      <section>
        <div className="lywi-caption">
          <strong>文件 · {plan.files.length}</strong>
          <small>
            新增 {count('A')} · 修改 {count('M')} · 删除 {count('D')}
          </small>
        </div>
        {plan.files.length > 8 && (
          <input
            className="lyc-input"
            type="search"
            aria-label="筛选任务变更文件"
            placeholder="筛选路径，不改变合入范围"
            value={query}
            onChange={(e) => filter(e.currentTarget.value)}
          />
        )}
        {!!query.trim() && (
          <p>
            显示 {selected.length} / {plan.files.length} 个文件，筛选不影响合入范围。
          </p>
        )}
        {!!plan.skipped && <p>已略去 {plan.skipped} 个特殊、私密或不支持的路径。</p>}
        {plan.truncated && (
          <p>{plan.files.length ? '仅列出前 1,200 个文件。' : '无法完整读取这份文件清单。'}</p>
        )}
        <div className="lywi-files">
          {selected.length > 0 ? (
            <FileRows files={selected} show={(file) => compare(file.path)} disabled={busy} />
          ) : (
            <p>
              {plan.files.length
                ? '没有匹配的路径。'
                : plan.skipped || plan.truncated
                  ? '没有可展示的普通文件。'
                  : '此范围没有最终文件变化。'}
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
export function TaskReviewDialog({ workspace, lease, selection, drafts, close, refresh }: Props) {
  const [plan, show] = useState<WorktreeComparison>()
  const [commits, display] = useState<CommitPage>()
  const [patch, diff] = useState<Comparison>()
  const [receipt, done] = useState<WorktreeMerged>()
  const [issue, warn] = useState('')
  const [progress, wait] = useState<'reading' | 'files' | 'return' | 'merge'>('reading')
  const [busy, working] = useState(true)
  const active = useRef<WorktreeComparison | undefined>(undefined)
  const performing = useRef(false)
  const visit = useRef(0)
  const task = workspace.project?.id === selection.folderId
  const writable = !task && plan?.status === 'ready'
  const changed = !!(
    plan &&
    selection.prior &&
    (plan.taskHead !== selection.prior.taskHead ||
      plan.targetHead !== selection.prior.targetHead ||
      plan.from !== selection.prior.from)
  )
  const load = useCallback(async () => {
    const key = ++visit.current
    wait('reading')
    working(true)
    warn('')
    show(undefined)
    display(undefined)
    diff(undefined)
    if (active.current) void workspace.discard(active.current).catch(() => {})
    active.current = undefined
    try {
      const next = await workspace.compareWorktree(selection.folderId, lease)
      if (key !== visit.current) {
        void workspace.discard(next).catch(() => {})
        return
      }
      active.current = next
      show(next)
      display(next.commits)
    } catch (e) {
      if (key === visit.current) warn(problem(e))
    } finally {
      if (key === visit.current) working(false)
    }
  }, [workspace, lease, selection.folderId])
  useEffect(() => {
    void load()
    return () => {
      visit.current++
      if (active.current) void workspace.discard(active.current).catch(() => {})
    }
  }, [load, workspace])
  useEffect(() => {
    if (!plan || receipt || busy) return
    const timer = setTimeout(
      () => warn('这次核对已超过 10 分钟，请刷新对照。'),
      Math.max(0, plan.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [plan, busy, receipt])
  async function act(kind: 'files' | 'merge' | 'return', run: (item: WorktreeComparison) => Promise<void>) {
    if (!plan || busy || issue || plan !== active.current || performing.current) return
    performing.current = true
    wait(kind)
    working(true)
    const key = visit.current
    try {
      await run(plan)
    } catch (e) {
      if (key === visit.current) warn(problem(e))
    } finally {
      performing.current = false
      if (key === visit.current) working(false)
    }
  }
  function compare(path: string) {
    void act('files', async (item) => {
      const patch = await workspace.worktreeDifference(item, path)
      if (active.current === item)
        diff({
          title: '任务差异',
          hint: short(item.from) + ' → ' + short(item.taskHead),
          path,
          patch,
          locatable: false,
        })
    })
  }
  function page(offset: number) {
    void act('files', async (item) => {
      const next = await workspace.worktreeCommits(item, offset)
      if (active.current === item) display(next)
    })
  }
  function merge() {
    if (!writable) return
    void act('merge', async (item) => {
      const result = await workspace.mergeWorktree(item)
      active.current = undefined
      done(result)
      refresh()
    })
  }
  const writing = busy && (progress === 'merge' || progress === 'return')
  const dismiss = () => {
    if (!writing) close()
  }
  return (
    <Modal
      title={receipt ? '任务已合入' : writable ? '合入任务提交' : '查看任务差异'}
      hint={plan ? '原仓库 · ' + plan.primaryName : '正在核对任务与原仓库'}
      wide
      extra="lyc-modal lywi-dialog"
      close={dismiss}
      foot={
        <>
          {issue && (
            <p className="lywi-alert" role="alert">
              {issue}
            </p>
          )}
          <button type="button" className="btn" disabled={writing} onClick={dismiss}>
            {receipt ? '完成' : '关闭'}
          </button>
          {receipt ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => workspace.showRepository('history')}
            >
              查看提交历史
            </button>
          ) : (
            <>
              {(!busy || progress === 'reading') && (
                <button type="button" className="btn" disabled={busy} onClick={() => void load()}>
                  <RefreshCw size={15} />
                  刷新对照
                </button>
              )}
              {plan && !issue && task && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void act('return', (item) => reviewAtHome(workspace, item))}
                >
                  {writing ? <Spinner /> : <ArrowLeft size={15} />}返回原仓库核对
                </button>
              )}
              {writable && !issue && (
                <button type="button" className="btn primary" disabled={busy} onClick={merge}>
                  {writing ? <Spinner /> : <GitMerge size={15} />}
                  {writing ? '正在合入' : '合入任务提交'}
                </button>
              )}
            </>
          )}
        </>
      }
    >
      {receipt ? (
        <div className="lywi-success" role="status">
          <CheckCircle2 size={30} />
          <strong>
            「{receipt.branch}」已快进 {receipt.count} 个提交
          </strong>
          <code>
            {short(receipt.previous)} → {short(receipt.head)}
          </code>
          <p>已更新原仓库的 {receipt.files.length} 个文件。任务分支和工作树仍保留在本机，未推送。</p>
          {receipt.notice && <p>{receipt.notice}</p>}
        </div>
      ) : plan && commits ? (
        <>
          <Branches plan={plan} />
          {changed && (
            <p className="lywi-alert">回到原仓库后检测到提交变化。以下为重新读取的范围，请核对。</p>
          )}
          {plan.reason && (
            <p className={plan.status === 'blocked' ? 'lywi-alert' : 'lywi-muted'}>{plan.reason}</p>
          )}
          {task && (
            <p className="lywi-muted">
              当前只读对照。返回会切换项目并结束任务目录的本机终端，恢复原仓库草稿后再检查冲突。确认前不会合入。
            </p>
          )}
          <Changes plan={plan} commits={commits} busy={busy || !!issue} move={page} compare={compare} />
          <div className="lywi-notes">
            {writable && (
              <p>
                确认后将「<bdi>{plan.base}</bdi>」快进到 <code>{short(plan.taskHead)}</code>，包含全部{' '}
                {plan.count} 个提交。共 {plan.files.length} 个文件有净变化，可点路径核对。
              </p>
            )}
            <small>
              只合入已提交的内容，保留任务分支和目录，不会推送。
              {plan.taskChanges ? '任务目录中另有未提交修改。' : ''}
              {plan.keptChanges ? '原仓库无关的本地修改将保留。' : ''}
              {drafts > 0 ? '当前目录有 ' + drafts + ' 份未保存草稿。' : ''}
            </small>
            {busy && progress === 'files' && (
              <p role="status">
                <Spinner /> 读取本地对照…
              </p>
            )}
          </div>
        </>
      ) : !issue ? (
        <div className="lywi-wait" role="status">
          <Spinner /> 正在核对本地提交和工作树…
        </div>
      ) : (
        <p>无法确认当前差异。请检查工作树登记、文件夹权限和分支状态。</p>
      )}
      {patch && <CompareModal value={patch} open={() => {}} close={() => diff(undefined)} />}
    </Modal>
  )
}
