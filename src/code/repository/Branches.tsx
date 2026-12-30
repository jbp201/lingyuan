import { useEffect, useRef, useState } from 'react'
import { Check, FolderGit2, GitBranch, GitBranchPlus } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import type { RepositoryIntent, RepositoryOverview, RepositoryPlan, RepositoryReceipt } from './contracts'
import type { CodeWorkspace } from '../workspace'
import { FileRows, problem } from './History'

type Actions = {
  busy: boolean
  prepare: (intent: RepositoryIntent) => void
}
export function Initialize({ busy, prepare }: Actions) {
  const [branch, name] = useState('main')
  return (
    <form
      className="lyr-init"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && branch.trim()) prepare({ kind: 'init', branch: branch.trim() })
      }}
    >
      <FolderGit2 size={30} strokeWidth={1.6} />
      <h3>将当前文件夹纳入版本管理</h3>
      <p>在这里新建本地 Git 仓库，随后按需选择暂存的文件。不会自动提交、发布或连接远程。</p>
      <label>
        初始分支
        <input
          className="lyc-input"
          value={branch}
          onChange={(e) => name(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
      </label>
      <button className="btn primary" disabled={busy || !branch.trim()}>
        <FolderGit2 size={16} />
        初始化仓库
      </button>
    </form>
  )
}

export function Branches({ overview, busy, prepare }: Actions & { overview: RepositoryOverview }) {
  const [value, name] = useState('')
  const [checkout, choose] = useState(true)
  const [query, filter] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = overview.branches.filter((b) => b.name.toLowerCase().includes(needle))
  return (
    <div className="lyr-branches">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim() && overview.head && !busy)
            prepare({ kind: 'create', branch: value.trim(), checkout })
        }}
      >
        <div>
          <input
            className="lyc-input"
            value={value}
            onChange={(e) => name(e.target.value)}
            disabled={busy}
            aria-label="新分支名"
            placeholder="填写新分支名"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="btn primary" disabled={busy || !value.trim() || !overview.head}>
            <GitBranchPlus size={16} />
            新建分支
          </button>
        </div>
        <label>
          <input
            type="checkbox"
            checked={checkout}
            onChange={(e) => choose(e.target.checked)}
            disabled={busy}
          />
          创建后切换到新分支
        </label>
        <small>
          {overview.head
            ? '从当前提交 ' + overview.head.slice(0, 10) + ' 创建。未提交的修改将保留在工作区。'
            : '首次提交后即可创建其他分支。'}
        </small>
      </form>
      <div className="lyr-caption">
        <strong>本地分支 · {overview.branches.length}</strong>
        {overview.branches.length > 6 && (
          <input
            type="search"
            className="lyc-input"
            placeholder="筛选分支"
            aria-label="筛选本地分支"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        )}
      </div>
      {overview.detached && <p>当前为游离提交。如需保留这个提交，可以先从这里新建分支。</p>}
      <div>
        {shown.map((b) => (
          <div className="lyr-branch" key={b.name} data-current={b.active}>
            <GitBranch size={17} />
            <span>
              <bdi>{b.name}</bdi>
              <small>
                {b.head.slice(0, 10)}
                {b.upstream && ' · 跟踪 ' + b.upstream}
              </small>
            </span>
            {b.active ? (
              <strong>
                <Check size={15} />
                当前
              </strong>
            ) : b.occupied ? (
              <small>其他工作树使用中</small>
            ) : (
              <button
                type="button"
                className="btn sm"
                disabled={busy}
                aria-label={'切换到 ' + b.name}
                onClick={() => prepare({ kind: 'switch', branch: b.name })}
              >
                切换
              </button>
            )}
          </div>
        ))}
      </div>
      {needle && !shown.length && <p>没有匹配的本地分支。</p>}
      {overview.branchesTruncated && <small>分支较多，仅显示前 500 个。</small>}
    </div>
  )
}

const act = { init: '初始化仓库', create: '创建分支', switch: '切换分支' }
export function ConfirmBranch({
  plan,
  workspace,
  drafts,
  cancel,
  applied,
  compare,
}: {
  plan: RepositoryPlan
  workspace: CodeWorkspace
  drafts: number
  cancel: () => void
  applied: (result: RepositoryReceipt) => void
  compare: (title: string, path: string, load: () => Promise<string>) => void
}) {
  const submitting = useRef(false)
  const [busy, wait] = useState(false)
  const [issue, warn] = useState('')
  useEffect(() => {
    const timer = setTimeout(
      () => warn('本次审阅已过期，请返回刷新后重试。'),
      Math.max(0, plan.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [plan])
  async function approve() {
    if (submitting.current || issue) return
    submitting.current = true
    wait(true)
    try {
      applied(await workspace.applyRepository(plan))
    } catch (e) {
      warn(problem(e))
    } finally {
      submitting.current = false
      wait(false)
    }
  }
  const label = plan.kind === 'create' && plan.checkout ? '创建并切换' : act[plan.kind]
  return (
    <Modal
      title={'确认' + act[plan.kind]}
      hint={workspace.project?.location || workspace.project?.name}
      extra="lyc-modal lyr-confirm"
      close={() => {
        if (!submitting.current) cancel()
      }}
      foot={
        <>
          <button className="btn" type="button" disabled={busy} onClick={cancel}>
            {issue ? '返回刷新' : '取消'}
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={busy || !!issue}
            onClick={() => void approve()}
          >
            {busy ? <Spinner /> : <Check size={15} />}
            {label}
          </button>
        </>
      }
    >
      <div className="lyr-confirm-body">
        {plan.branch && (
          <p>
            当前分支 <bdi>{plan.branch}</bdi> · {plan.head?.slice(0, 10)}
          </p>
        )}
        <strong>
          {plan.kind === 'init' ? '初始分支' : '目标分支'} <bdi>{plan.target}</bdi>
          {plan.targetHead && ' · ' + plan.targetHead.slice(0, 10)}
        </strong>
        {plan.kind === 'init' ? (
          <p>
            只创建本地 .git 目录，不复制 Git
            模板，也不暂存或上传文件。如果这是其他仓库的子文件夹，请先核对项目位置。
          </p>
        ) : (
          <>
            <p>
              {plan.kind === 'create' && !plan.checkout
                ? '仅新建分支，仍停留在当前分支。'
                : plan.files.length
                  ? '切换将更新以下 ' + plan.files.length + ' 个文件。点选文件可核对差异。'
                  : '目标与当前提交相同，工作区文件不变。'}
            </p>
            {!!(plan.carried || drafts) && (
              <p className="lyr-carry">
                {plan.carried ? '未提交的变更将保留在工作区。' : ''}
                {drafts ? drafts + ' 个未保存草稿将保留，不会一并提交。' : ''}
              </p>
            )}
            {!!plan.files.length && (
              <FileRows
                files={plan.files}
                disabled={busy}
                show={(file) =>
                  compare('分支切换差异', file.path, () => workspace.repositoryTransition(plan, file.path))
                }
              />
            )}
          </>
        )}
        {issue && (
          <p className="lyc-error" role="alert">
            {issue}
          </p>
        )}
      </div>
    </Modal>
  )
}
