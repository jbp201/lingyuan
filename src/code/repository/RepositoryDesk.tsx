import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Cloud,
  FileClock,
  Files,
  GitBranch,
  GitFork,
  GitCommitHorizontal,
  History as HistoryIcon,
  RefreshCw,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../../ui/primitives'
import type { CodeState, CodeWorkspace } from '../workspace'
import { dirty } from '../workspace'
import { CompareModal, DiffView, type Comparison, type Locate } from '../DiffView'
import { GitChanges } from '../GitChanges'
import type { TimelineRequest } from '../FileTimeline'
import type { ChangePart, HistoryRevision } from '../context-parts'
import type {
  RepositoryIntent,
  RepositoryOverview,
  RepositoryPlan,
  RepositoryReceipt,
  RepositoryTab,
} from './contracts'
import { Branches, ConfirmBranch, Initialize } from './Branches'
import { History, problem } from './History'
import { RemotePanel } from './RemotePanel'
import { Worktrees } from '../worktrees/Worktrees'
import './repository.css'

interface Props {
  workspace: CodeWorkspace
  state: CodeState
  initial: RepositoryTab
  open: Locate
  timeline: (request: TimelineRequest) => void
  stage?: (part: ChangePart) => void
}
const tabs = [
  ['changes', '变更', Files],
  ['history', '历史', HistoryIcon],
  ['branches', '分支', GitBranch],
  ['remote', '远程', Cloud],
  ['worktrees', '工作树', GitFork],
] as const
function summary(r: RepositoryReceipt) {
  if (r.kind === 'init') return '已创建本地仓库，初始分支为「' + r.branch + '」。'
  if (!r.checkout) return '已新建「' + r.target + '」，当前仍在「' + r.branch + '」。'
  return (
    (r.kind === 'create' ? '已创建并切换到「' : '已切换到「') +
    r.branch +
    '」。' +
    (r.files.length ? '更新了 ' + r.files.length + ' 个文件。' : '')
  )
}

export default function RepositoryDesk({ workspace, state, initial, open, timeline, stage }: Props) {
  const project = state.project!
  const lease = project.lease
  const [tab, choose] = useState<RepositoryTab>(initial)
  const [request, forget] = useState(state.repositoryView?.request)
  const [data, show] = useState<RepositoryOverview>()
  const [selected, select] = useState<Comparison>()
  const [comparison, view] = useState<Comparison>()
  const [receipt, notice] = useState('')
  const [error, issue] = useState('')
  const [plan, review] = useState<RepositoryPlan>()
  const [loading, wait] = useState(false)
  const [progress, checking] = useState(false)
  const alive = useRef(true)
  const sequence = useRef(0)
  const current = useRef<RepositoryPlan | undefined>(undefined)
  const busy = loading || progress || state.opening || state.writing || state.running
  const drafts = state.tabs.filter(dirty)
  const hide = () => workspace.closeRepository()
  const load = useCallback(async () => {
    const id = ++sequence.current
    wait(true)
    issue('')
    try {
      const next = await workspace.repositoryOverview(lease)
      if (!alive.current || sequence.current !== id) return
      show(next)
      if (next.worktree) choose((tab) => (tab === 'branches' || tab === 'remote' ? 'worktrees' : tab))
      select(undefined)
    } catch (error) {
      if (alive.current && sequence.current === id) issue(problem(error))
    } finally {
      if (alive.current && sequence.current === id) wait(false)
    }
  }, [workspace, lease])

  useEffect(() => {
    alive.current = true
    void load()
    return () => {
      alive.current = false
      sequence.current++
      if (current.current) void workspace.discard(current.current).catch(() => {})
    }
  }, [workspace, load])

  async function prepare(intent: RepositoryIntent) {
    if (busy || current.current) return
    checking(true)
    issue('')
    notice('')
    try {
      const draft = await workspace.prepareRepository(intent, lease)
      if (!alive.current) {
        await workspace.discard(draft)
        return
      }
      current.current = draft
      review(draft)
    } catch (e) {
      if (alive.current) issue(problem(e))
    } finally {
      if (alive.current) checking(false)
    }
  }
  function cancel() {
    if (current.current) void workspace.discard(current.current).catch(() => {})
    current.current = undefined
    review(undefined)
    issue('')
    void load()
  }
  function applied(result: RepositoryReceipt) {
    current.current = undefined
    review(undefined)
    if (!alive.current) return
    notice([summary(result), result.notice].filter(Boolean).join(' '))
    choose('changes')
    void load()
  }
  async function compare(
    title: string,
    path: string,
    read: () => Promise<string>,
    revision?: HistoryRevision,
  ) {
    const pending = current.current
    checking(true)
    try {
      const patch = await read()
      if (alive.current && pending === current.current)
        view({
          title,
          path,
          patch,
          hint: revision
            ? (revision.parent ? '对照父提交 ' + revision.parent.slice(0, 12) : '初始提交') + ' · 历史版本'
            : path,
          locatable: false,
          origin: revision ? 'history' : undefined,
          revision,
        })
    } catch (e) {
      if (alive.current && pending === current.current)
        view({ title, path, patch: problem(e), hint: path, locatable: false })
    } finally {
      if (alive.current) checking(false)
    }
  }
  function fileHistory(path: string) {
    hide()
    timeline({ path, git: true })
  }
  function locate(line: number) {
    if (!selected) return
    hide()
    open(selected.path, line, 1)
  }
  const attach =
    stage && selected?.origin
      ? (text: string) => {
          hide()
          stage({ kind: 'diff', path: selected.path, origin: selected.origin!, text })
        }
      : undefined
  const ready = !!data?.initialized && data.runtime !== 'missing'
  return (
    <Modal
      title={data?.worktree ? 'Git 任务工作树' : 'Git 仓库'}
      hint={project.name}
      wide
      extra="lyc-modal lyr-desk"
      close={() => {
        if (!state.writing) hide()
      }}
    >
      <div className="lyr-toolbar">
        {ready && data ? (
          <button
            className="lyr-current"
            type="button"
            title={data.worktree ? '查看任务工作树' : '查看本地分支'}
            disabled={busy}
            onClick={() => {
              forget(undefined)
              choose(data.worktree ? 'worktrees' : 'branches')
            }}
          >
            <GitBranch size={16} />
            <bdi>{data.branch}</bdi>
            <ChevronRight size={14} />
          </button>
        ) : (
          <strong>当前文件夹</strong>
        )}
        {ready && data && (
          <code title={data.head ?? undefined}>{data.head?.slice(0, 10) || '尚未提交'}</code>
        )}
        {ready && data && !!(data.ahead || data.behind) && (
          <span
            className="lyr-tracking"
            title={data.upstream ? '相对上次同步的 ' + data.upstream : '相对上次同步的上游分支'}
          >
            <ArrowUp size={13} />
            {data.ahead}
            <ArrowDown size={13} />
            {data.behind}
          </span>
        )}
        <div className="lyr-spacer" />
        {data && data.runtime !== 'missing' && (
          <small>{data.runtime === 'system' ? '系统 Git' : '内置 Git'}</small>
        )}
        {loading || progress ? (
          <Spinner />
        ) : (
          <IconButton
            label="刷新仓库"
            icon={RefreshCw}
            size={16}
            disabled={busy}
            onClick={() => void load()}
          />
        )}
      </div>
      {ready && (
        <div className="lyr-tabs lyw-tabs" role="group" aria-label="仓库视图">
          {tabs
            .filter(([id]) => !data?.worktree || !['branches', 'remote'].includes(id))
            .map(([id, title, Icon]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === tab}
                disabled={busy}
                onClick={() => {
                  forget(undefined)
                  choose(id)
                  issue('')
                  notice('')
                }}
              >
                <Icon size={15} />
                {title}
                {id === 'changes' && !!data?.files.length && <small>{data.files.length}</small>}
              </button>
            ))}
        </div>
      )}
      {receipt && (
        <p className="lyr-receipt" role="status">
          {receipt}
        </p>
      )}
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
      {data?.runtime === 'missing' ? (
        <div className="lyr-blank">
          <GitBranch size={25} />
          <strong>未找到 Git 组件</strong>
          <p>请安装包含 Git 的灵元桌面版，或安装 Git for Windows。编辑器与本机备份仍可使用。</p>
          <button className="btn" type="button" disabled={busy} onClick={() => void load()}>
            重新检测
          </button>
        </div>
      ) : data && !data.initialized ? (
        <Initialize busy={busy} prepare={(intent) => void prepare(intent)} />
      ) : ready && data ? (
        <>
          <div className="lyr-split" hidden={tab !== 'changes'}>
            <div className="lyr-index lyr-work">
              <GitChanges
                key={data.branch}
                inventory={state.files}
                drafts={drafts.map((t) => t.path).join('\0')}
                workspace={workspace}
                blocked={busy}
                compare={select}
                history={fileHistory}
                repository={data}
                reload={load}
              />
            </div>
            <div className="lyr-content lyr-diff">
              {selected ? (
                <>
                  <div className="lyr-caption">
                    <strong title={selected.path}>{selected.path}</strong>
                    <button className="text-btn" type="button" onClick={() => fileHistory(selected.path)}>
                      <FileClock size={14} />
                      文件历史
                    </button>
                  </div>
                  <small>{selected.hint}</small>
                  <DiffView
                    key={selected.path + selected.title}
                    patch={selected.patch}
                    navigate={selected.locatable ? locate : undefined}
                    attach={attach}
                  />
                </>
              ) : (
                <div className="lyr-blank">
                  <GitCommitHorizontal size={27} />
                  <strong>{data.files.length ? '选择文件查看本次差异' : '没有可见的文件变更'}</strong>
                  <p>
                    {data.files.length
                      ? '勾选文件并审阅暂存，再核对完整暂存区提交。'
                      : data.skipped
                        ? '有无法完整展示的路径，请查看变更提示。'
                        : '保存编辑后刷新仓库，或查看此前提交。'}
                  </p>
                  {drafts.length > 0 && <p>还有 {drafts.length} 个编辑器草稿，尚未计入 Git 变更。</p>}
                  {data.head && (
                    <button type="button" className="text-btn" onClick={() => choose('history')}>
                      查看提交历史
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          {tab === 'history' && (
            <History
              key={data.branch + data.head}
              head={data.head}
              lease={lease}
              workspace={workspace}
              compare={(...args) => void compare(...args)}
            />
          )}
          {tab === 'branches' && (
            <Branches overview={data} busy={busy} prepare={(intent) => void prepare(intent)} />
          )}
          {tab === 'worktrees' && (
            <Worktrees
              workspace={workspace}
              lease={lease}
              overview={data}
              busy={busy}
              drafts={drafts.length}
              refresh={() => void load()}
            />
          )}
          {tab === 'remote' && (
            <RemotePanel
              workspace={workspace}
              lease={lease}
              busy={busy}
              overview={data}
              request={request}
              refresh={() => void load()}
              done={(result) => {
                forget(undefined)
                notice([result.message, result.notice].filter(Boolean).join(' '))
                void load()
              }}
            />
          )}
        </>
      ) : (
        !error && <div className="lyr-blank">正在读取本地仓库…</div>
      )}
      {plan && (
        <ConfirmBranch
          plan={plan}
          workspace={workspace}
          drafts={drafts.length}
          cancel={cancel}
          applied={applied}
          compare={(...args) => void compare(...args)}
        />
      )}
      {comparison && (
        <CompareModal
          value={comparison}
          close={() => view(undefined)}
          open={open}
          stage={
            stage && comparison.revision
              ? (part) => {
                  workspace.assertCurrent(lease)
                  stage(part)
                  hide()
                }
              : undefined
          }
        />
      )}
    </Modal>
  )
}
