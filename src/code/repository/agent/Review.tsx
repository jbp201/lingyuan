import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  UserRound,
} from 'lucide-react'
import { safeError } from '../../../core/app'
import type { Approval } from '../../../core/types'
import { Spinner, errorCaption } from '../../../ui/primitives'
import { TaskFolder } from '../../worktrees/TaskFolder'
import ProjectPatch from '../../../ui/ProjectPatch'
import RemoteReview from '../RemoteReview'
import { fileDiff } from '../../patch'
import type { GitMessage } from '../../contracts'
import { currentGitCard, gitConsent, type GitCard } from './gate'
import './review.css'

type Props = { request: Approval; thread: string; resolve: (allow: boolean, note?: string) => void }
type Details = { path: string; text?: string; error?: string }
const empty: GitMessage = { subject: '', body: '', name: '', email: '' }

export default function RepositoryApproval({ request, thread, resolve }: Props) {
  const card = currentGitCard(request, thread)
  if (!card)
    return (
      <section className="approval">
        <p>Git 申请已过期。</p>
        <button className="btn" onClick={() => resolve(false)}>
          结束核对
        </button>
      </section>
    )
  return <Review key={request.id} card={card} resolve={resolve} />
}
function Review({ card, resolve }: { card: GitCard; resolve: Props['resolve'] }) {
  const { operation: op, workspace } = card
  const [draft, change] = useState<GitMessage>(() => (op.tag === 'commit' ? op.draft : empty))
  const [details, view] = useState<Details>()
  const [issue, report] = useState('')
  const [more, extend] = useState(false)
  if (op.tag === 'worktree') return <TaskFolder card={card} resolve={resolve} />
  if (op.tag === 'remote')
    return (
      <RemoteReview
        inline
        workspace={workspace}
        plan={op.plan}
        issue={issue}
        cancel={() => resolve(false)}
        approve={() => {
          try {
            gitConsent(card)
            resolve(true)
          } catch (e) {
            report(safeError(e))
          }
        }}
      />
    )
  const { plan } = op
  const transfer = op.tag === 'branch'
  const commit = op.tag === 'commit'
  const Icon = transfer ? GitBranch : commit ? GitCommitHorizontal : Layers
  const action =
    op.tag === 'branch'
      ? op.plan.kind === 'init'
        ? '初始化仓库'
        : op.plan.kind === 'switch'
          ? '切换分支'
          : op.plan.checkout
            ? '新建并切换'
            : '新建分支'
      : op.tag === 'commit'
        ? op.combined
          ? '暂存并提交'
          : '提交暂存区'
        : op.plan.kind === 'unstage'
          ? '取消暂存'
          : '暂存改动'
  const label = op.tag === 'branch' ? op.plan.target : plan.branch
  const mixed = op.tag !== 'branch' && op.plan.files.some((f) => f.mixed)
  const pending = op.tag !== 'branch' && op.plan.files.some((f) => workspace.isDirty(f.path))
  const files = plan.files.slice(0, more ? plan.files.length : 5)
  async function open(path: string) {
    if (details?.path === path) {
      view(undefined)
      return
    }
    const sample: Details = { path }
    view(sample)
    try {
      let text = ''
      if (op.tag === 'worktree') return
      if (op.tag === 'branch') text = await workspace.repositoryTransition(op.plan, path)
      else {
        const file = op.plan.files.find((f) => f.path === path)
        if (!file || !('before' in file)) throw Error('文件不在本次申请中。')
        text = fileDiff({ path, previous: null, before: file.before, text: file.after ?? '' })
        if (file.after === null) text = text.replace(/^\+\+\+ .+$/m, '+++ /dev/null')
      }
      view((current) => (current === sample ? { path, text } : current))
    } catch (e) {
      view((current) => (current === sample ? { path, error: safeError(e) } : current))
    }
  }
  function yes() {
    try {
      gitConsent(card, draft)
      resolve(true)
    } catch (e) {
      report(safeError(e))
    }
  }
  return (
    <section className="approval ly-git-request" aria-label="核对 Git 操作">
      <header>
        <Icon size={17} />
        <strong>{action}</strong>
        <span title={label}>
          <bdi>{label}</bdi>
        </span>
      </header>
      {op.tag === 'branch' && op.plan.kind !== 'init' && (
        <p>
          {op.plan.checkout ? '从 ' + (plan.branch || '当前提交') + ' 切换。' : '保持当前分支。'}
          {op.plan.carried ? '本机有 ' + op.plan.carried + ' 项改动会保留。' : ''}
        </p>
      )}
      {op.tag === 'branch' && op.plan.kind === 'init' && (
        <p>在当前文件夹建立本地 Git 仓库，不提交或上传文件。</p>
      )}
      {op.tag === 'commit' && (
        <div className="ly-git-fields">
          <label>
            提交说明
            <input
              className="input"
              aria-label="本次提交标题"
              value={draft.subject}
              maxLength={160}
              onChange={(e) => change({ ...draft, subject: e.currentTarget.value })}
            />
          </label>
          <details open={!!op.draft.body || undefined}>
            <summary>详细说明</summary>
            <textarea
              className="input"
              aria-label="本次提交正文"
              value={draft.body}
              rows={3}
              maxLength={6000}
              onChange={(e) => change({ ...draft, body: e.currentTarget.value })}
            />
          </details>
          <details open={!op.draft.name || !op.draft.email || undefined}>
            <summary>
              <UserRound size={14} /> {draft.name?.trim() || '填写提交作者'}
            </summary>
            <div className="ly-git-who">
              <label>
                姓名
                <input
                  className="input"
                  autoComplete="off"
                  aria-label="提交作者姓名"
                  value={draft.name}
                  maxLength={120}
                  onChange={(e) => change({ ...draft, name: e.currentTarget.value })}
                />
              </label>
              <label>
                邮箱
                <input
                  className="input"
                  autoComplete="off"
                  aria-label="提交作者邮箱"
                  value={draft.email}
                  maxLength={254}
                  onChange={(e) => change({ ...draft, email: e.currentTarget.value })}
                />
              </label>
            </div>
            <p>姓名和邮箱会写入提交历史。此处不更改全局 Git 设置。</p>
          </details>
        </div>
      )}
      {files.length > 0 && (
        <div className="ly-git-file-list">
          <p>
            {commit && !op.combined ? '完整暂存区' : '本次涉及'} · {plan.files.length} 个文件
          </p>
          {files.map((file) => (
            <div key={file.path}>
              <button
                className="ly-git-file"
                type="button"
                aria-expanded={details?.path === file.path}
                onClick={() => void open(file.path)}
              >
                {details?.path === file.path ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <bdi>{file.path}</bdi>
                <small>
                  {'status' in file
                    ? { A: '新增', D: '删除', M: '修改' }[file.status]
                    : file.after === null
                      ? '删除'
                      : file.before === null
                        ? '新增'
                        : '修改'}
                </small>
              </button>
              {details?.path === file.path &&
                (details.error ? (
                  errorCaption(details.error)
                ) : details.text === undefined ? (
                  <Spinner />
                ) : details.text ? (
                  <ProjectPatch text={details.text} />
                ) : (
                  <p>文件格式或属性有变化。</p>
                ))}
            </div>
          ))}
          {plan.files.length > 5 && (
            <button className="text-btn" onClick={() => extend(!more)}>
              {more ? '收起' : '展开其余 ' + (plan.files.length - 5) + ' 项'}
            </button>
          )}
        </div>
      )}
      {(pending || mixed) && (
        <p className="ly-git-warning">
          {pending ? '有未保存的草稿，本次不包含草稿。' : ''}
          {mixed ? (commit ? '部分文件另有未暂存的改动。' : '有部分暂存的文件，请核对完整差异。') : ''}
        </p>
      )}
      {op.tag === 'commit' && <p>仅生成本地提交。{op.combined ? '如提交中断，请核对暂存区。' : ''}</p>}
      {errorCaption(issue)}
      <div className="row end wrap">
        <button className="btn" onClick={() => resolve(false)}>
          拒绝
        </button>
        <button className="btn primary" onClick={yes}>
          <Check size={15} />
          确认{action}
        </button>
      </div>
    </section>
  )
}
