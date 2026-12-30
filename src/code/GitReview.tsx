import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Search,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { GitIntent, GitMessage, GitPlan, GitReceipt, GitReviewFile } from './contracts'
import type { CodeWorkspace } from './workspace'
import { gitMessage } from './git-input'
import { describeIndex, proposedText, trackText } from './commit-note'
import { CommitNote } from './CommitNote'
import { fileDiff } from './patch'
import { DiffView } from './DiffView'
import { lineCount } from './timeline'
import { TimelineOriginal } from './TimelineOriginal'

type Props = {
  initial: GitPlan
  intent: GitIntent
  workspace: CodeWorkspace
  draft?: GitMessage
  dismiss: (draft?: GitMessage) => void
  applied: (receipt: GitReceipt, plan: GitPlan) => void
}
const labels = {
  stage: { title: '审阅暂存内容', action: '确认暂存', from: '当前暂存版', to: '将暂存的版本' },
  unstage: { title: '审阅取消暂存', action: '确认取消暂存', from: '当前暂存版', to: '还原至 HEAD' },
  commit: { title: '审阅本地提交', action: '确认本地提交', from: '当前 HEAD', to: '将提交的版本' },
  undoIndex: {
    title: '还原上次暂存操作',
    action: '确认还原暂存区',
    from: '当前暂存版',
    to: '操作前暂存版',
  },
}
const flag = (file: GitReviewFile): 'A' | 'D' | 'M' =>
  file.before === null ? 'A' : file.after === null ? 'D' : 'M'
const stateName = { A: '添加', D: '移除', M: '修改' }
function needsPaging(text: string | null) {
  if (!text) return false
  if (lineCount(text) > 60_000) return true
  let from = 0
  while (from < text.length) {
    const newline = text.indexOf('\n', from)
    if ((newline < 0 ? text.length : newline) - from > 12_000) return true
    if (newline < 0) break
    from = newline + 1
  }
  return false
}
const reason = (error: unknown) =>
  error instanceof Error ? error.message : String(error ?? '请重新审阅。')

function FileViewer({ file, kind, dirty }: { file: GitReviewFile; kind: GitPlan['kind']; dirty: boolean }) {
  const [raw, open] = useState<'before' | 'after'>()
  const changes = useMemo(() => {
    if (file.before === file.after) return { note: '文本相同，请核对文件模式及版本标识。' }
    if (file.before === null && file.after === '') return { note: '新增一个空文件。' }
    if (file.before === '' && file.after === null) return { note: '移除一个空文件。' }
    if (needsPaging(file.before) || needsPaging(file.after))
      return { note: '文件行数较多或单行过长，请打开上方可用的版本逐页核对。' }
    return {
      patch: fileDiff({ path: file.path, before: file.before, text: file.after ?? '', previous: null }),
    }
  }, [file])
  const description = labels[kind]
  return (
    <section className="lyc-git-inspector">
      <div className="lyc-git-inspector-name">
        <FileDiff size={16} />
        <strong title={file.path}>{file.path}</strong>
        <small>{stateName[flag(file)]}</small>
      </div>
      <div className="lyc-git-sides">
        {(['before', 'after'] as const).map((side) => {
          const name = side === 'before' ? description.from : description.to
          const label = side === 'before' ? file.from : file.to
          return (
            <button
              key={side}
              type="button"
              disabled={file[side] === null}
              title={file[side] === null ? label : '查看完整版本 · ' + label}
              aria-label={'查看' + name}
              onClick={() => open(side)}
            >
              <b>{name}</b>
              <small>{label}</small>
            </button>
          )
        })}
      </div>
      {(dirty || file.mixed) && (
        <p className="lyc-git-caution">
          {dirty ? '未保存的编辑器内容不会参与本次操作。' : ''}
          {file.mixed &&
            (kind === 'commit'
              ? '工作区另有变化，本次只提交已暂存版本。'
              : kind === 'stage'
                ? '整文件暂存将替换这个文件之前的暂存内容。'
                : '工作区和暂存区不同，请核对要撤下的内容。')}
        </p>
      )}
      <div className="lyc-git-preview">
        {changes.patch ? <DiffView patch={changes.patch} /> : <p className="lyc-inset">{changes.note}</p>}
      </div>
      {raw && file[raw] !== null && (
        <TimelineOriginal
          heading={raw === 'before' ? description.from : description.to}
          title={file.path}
          close={() => open(undefined)}
          diff={{ source: file[raw] ?? '', current: null, blocks: [], whole: false }}
        />
      )}
    </section>
  )
}

function CommitForm({
  value,
  edit,
  note,
  plan,
  unseen,
  inspect,
}: {
  value: GitMessage
  edit: (value: GitMessage) => void
  note: ReactNode
  plan: GitPlan
  unseen: number
  inspect: () => void
}) {
  let validation = ''
  try {
    gitMessage(value)
  } catch (error) {
    validation = reason(error)
  }
  return (
    <section className="lyc-git-message">
      <header>
        <GitCommitHorizontal size={19} />
        <span>将全部 {plan.files.length} 个暂存文件提交到</span>
        <strong title={plan.branch}>{plan.branch}</strong>
      </header>
      {note}
      {unseen > 0 && (
        <div className="lyc-git-unseen">
          <span>还有 {unseen} 个文件未打开。</span>
          <button className="text-btn" type="button" onClick={inspect}>
            查看下一份
          </button>
        </div>
      )}
      <label className="field">
        <span>提交标题</span>
        <input
          autoFocus
          className="lygn-subject"
          title={value.subject || undefined}
          value={value.subject}
          aria-label="提交标题"
          maxLength={160}
          placeholder="简述这次修改"
          onChange={(event) => edit({ ...value, subject: event.currentTarget.value })}
        />
      </label>
      <label className="field">
        <span>正文（可选）</span>
        <textarea
          rows={4}
          value={value.body}
          maxLength={6000}
          aria-label="提交正文"
          placeholder="补充原因、影响范围与验证结果"
          onChange={(event) => edit({ ...value, body: event.currentTarget.value })}
        />
      </label>
      <div className="lyc-git-identity">
        <label className="field">
          <span>作者姓名</span>
          <input
            value={value.name}
            aria-label="作者姓名"
            maxLength={120}
            autoComplete="off"
            onChange={(event) => edit({ ...value, name: event.currentTarget.value })}
          />
        </label>
        <label className="field">
          <span>作者邮箱</span>
          <input
            value={value.email}
            aria-label="作者邮箱"
            maxLength={254}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => edit({ ...value, email: event.currentTarget.value })}
          />
        </label>
      </div>
      <p>姓名和邮箱会写入本次提交，将来分享仓库时可见。这里的编辑不更改 Git 配置。</p>
      {validation && (
        <p role="status" className="lyc-git-caution">
          {validation}
        </p>
      )}
    </section>
  )
}

export function GitReview({ initial, intent, workspace, draft, dismiss, applied }: Props) {
  const [plan, replace] = useState(initial)
  const [value, edit] = useState<GitMessage>(
    () =>
      draft ?? {
        subject: '',
        body: '',
        name: initial.identity?.name ?? '',
        email: initial.identity?.email ?? '',
      },
  )
  const [index, move] = useState(0)
  const [origin, track] = useState(() => trackText({}, undefined, draft, ''))
  const [opened, mark] = useState(() => new Set([0]))
  const [filter, find] = useState('')
  const [compose, write] = useState(false)
  const [accepted, acknowledge] = useState(false)
  const [busy, working] = useState<'reload' | 'apply'>()
  const [error, warn] = useState('')
  const [expired, expire] = useState(false)
  const pending = useRef(false)
  const here = useRef<HTMLButtonElement>(null)
  const commit = plan.kind === 'commit'
  const label = labels[plan.kind]
  const file = plan.files[index]
  const dirty = plan.files.filter((item) => workspace.isDirty(item.path)).length
  const mixed = plan.files.filter((item) => item.mixed).length
  const unseen = plan.files.length - opened.size
  const needsAck = compose || (!commit && !!(dirty || mixed))
  const stale = expired || !!error
  const note = useMemo(
    () =>
      compose && plan.kind === 'commit'
        ? describeIndex(
            plan.files.map((file) => ({
              path: file.path,
              change: flag(file),
              from: file.from,
              to: file.to,
            })),
          )
        : undefined,
    [compose, plan],
  )
  function change(next: GitMessage, automatic = false) {
    track(trackText(origin, value, next, plan.id, automatic))
    edit(next)
    acknowledge(false)
  }
  function fill(undo: boolean) {
    if (!note || pending.current || stale) return
    if (Date.now() >= plan.expires) {
      acknowledge(false)
      expire(true)
      return
    }
    if (workspace.project?.lease !== plan.lease || workspace.getState().opening) {
      acknowledge(false)
      warn('项目已变化，请重新打开仓库变更。')
      return
    }
    change({ ...value, ...proposedText(value, origin, note, undo) }, true)
  }
  let valid = true
  if (compose)
    try {
      gitMessage(value)
    } catch {
      valid = false
    }
  useEffect(() => {
    const timer = setTimeout(() => expire(true), Math.max(0, plan.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [plan])
  useEffect(() => {
    here.current?.scrollIntoView({ block: 'nearest' })
  }, [index, compose])
  function select(n: number) {
    move(n)
    mark(new Set([...opened, n]))
  }
  function reviewNext() {
    find('')
    write(false)
    acknowledge(false)
    const next = plan.files.findIndex((_, i) => !opened.has(i))
    if (next >= 0) select(next)
  }
  function close() {
    if (pending.current) return
    void workspace.discard(plan).catch(() => undefined)
    dismiss(commit ? value : undefined)
  }
  async function reload() {
    if (pending.current) return
    pending.current = true
    working('reload')
    try {
      const next = await workspace.prepareGit(intent, plan.lease)
      replace(next)
      find('')
      move(0)
      mark(new Set([0]))
      write(false)
      acknowledge(false)
      warn('')
      expire(false)
    } catch (e) {
      warn(reason(e))
    } finally {
      working(undefined)
      pending.current = false
    }
  }
  async function confirm() {
    if (pending.current) return
    if (stale) {
      await reload()
      return
    }
    if (commit && !compose) {
      write(true)
      acknowledge(false)
      return
    }
    if (!valid || (needsAck && !accepted)) return
    pending.current = true
    working('apply')
    try {
      const result = await workspace.applyGit(plan, commit ? gitMessage(value) : undefined)
      applied(result, plan)
    } catch (e) {
      acknowledge(false)
      warn(reason(e))
    } finally {
      working(undefined)
      pending.current = false
    }
  }
  const term = filter.trim().toLowerCase()
  return (
    <Modal
      title={compose ? '填写提交说明' : label.title}
      close={close}
      wide
      extra="lyc-modal lyc-git-review"
      hint={
        plan.branch +
        ' · ' +
        (plan.head ? 'HEAD ' + plan.head.slice(0, 10) : commit ? '首次提交' : '尚无提交') +
        ' · ' +
        plan.files.length +
        ' 个文件'
      }
      foot={
        <>
          <button
            type="button"
            className="btn"
            disabled={!!busy}
            onClick={() => {
              if (compose && !stale) {
                write(false)
                acknowledge(false)
              } else close()
            }}
          >
            {compose && !stale ? '返回差异' : '关闭'}
          </button>
          <button
            className="btn primary"
            type="button"
            onClick={() => void confirm()}
            disabled={!!busy || (!stale && (!valid || (needsAck && !accepted)))}
          >
            {busy ? (
              <Spinner />
            ) : stale ? (
              <RefreshCw size={15} />
            ) : commit && !compose ? (
              <GitCommitHorizontal size={16} />
            ) : (
              <Check size={15} />
            )}
            {busy
              ? busy === 'reload'
                ? '正在复核'
                : '正在执行'
              : stale
                ? '重新审阅'
                : commit && !compose
                  ? '填写提交说明'
                  : label.action}
          </button>
        </>
      }
    >
      {compose ? (
        <fieldset disabled={!!busy} className="lyc-git-compose">
          <CommitForm
            value={value}
            edit={change}
            note={
              note && (
                <CommitNote note={note} origin={origin} review={plan.id} stale={stale} change={fill} />
              )
            }
            plan={plan}
            unseen={unseen}
            inspect={reviewNext}
          />
        </fieldset>
      ) : (
        <>
          <div className="lyc-git-review-head">
            <GitBranch size={14} />
            <span>
              {commit ? '完整暂存区' : '本次选择'} · 已打开 {opened.size} / {plan.files.length}
            </span>
            {unseen > 0 && (
              <button className="text-btn" type="button" onClick={reviewNext}>
                下一份未读
              </button>
            )}
            <IconButton
              icon={ChevronLeft}
              label="上一个文件"
              size={15}
              disabled={!index}
              onClick={() => select(index - 1)}
            />
            <IconButton
              icon={ChevronRight}
              label="下一个文件"
              size={15}
              disabled={index + 1 === plan.files.length}
              onClick={() => select(index + 1)}
            />
          </div>
          <div className="lyc-git-review-grid">
            <aside>
              {plan.files.length > 6 && (
                <div className="search-box">
                  <Search size={14} />
                  <input
                    value={filter}
                    placeholder="筛选文件"
                    aria-label="筛选审阅文件"
                    onChange={(event) => find(event.currentTarget.value)}
                  />
                </div>
              )}
              <div>
                {plan.files.map(
                  (item, i) =>
                    item.path.toLowerCase().includes(term) && (
                      <button
                        key={item.path}
                        type="button"
                        title={item.path}
                        aria-pressed={index === i}
                        data-review-path={item.path}
                        ref={index === i ? here : undefined}
                        onClick={() => select(i)}
                      >
                        <b data-flag={flag(item)}>{flag(item)}</b>
                        <span>{item.path}</span>
                        {opened.has(i) && <Check size={13} />}
                      </button>
                    ),
                )}
              </div>
              {term && <small>筛选不改变本次范围。</small>}
            </aside>
            <select
              aria-label="选择审阅文件"
              value={index}
              onChange={(event) => select(Number(event.currentTarget.value))}
            >
              {plan.files.map((item, i) => (
                <option key={item.path} value={i}>
                  {flag(item)} · {item.path}
                </option>
              ))}
            </select>
            <FileViewer
              key={plan.id + file.path}
              file={file}
              kind={plan.kind}
              dirty={workspace.isDirty(file.path)}
            />
          </div>
        </>
      )}
      <div className="lyc-git-scope">
        <p>
          {commit
            ? '仅在本机提交全部暂存内容，不推送。'
            : plan.kind === 'stage'
              ? '只暂存所选文件的已保存版本，可在版本不变时还原。'
              : plan.kind === 'unstage'
                ? '只取消所选文件的暂存，工作区内容保持原样。'
                : '仅还原上一次暂存操作，项目文件和草稿保持原样。'}
          {!!dirty && ' ' + dirty + ' 个文件另有未保存草稿。'}
          {!!mixed && ' ' + mixed + ' 个文件的工作区和暂存区不同。'}
        </p>
        {needsAck && !stale && (
          <label>
            <input
              type="checkbox"
              checked={accepted}
              disabled={!!busy}
              onChange={(event) => acknowledge(event.currentTarget.checked)}
            />
            {compose
              ? '我确认用上述身份提交全部 ' + plan.files.length + ' 个暂存文件'
              : plan.kind === 'stage' && mixed
                ? '已核对整文件暂存会替换的内容'
                : '已核对这些版本，保留编辑器中的草稿'}
          </label>
        )}
      </div>
      {stale && (
        <p className="lyc-error" role="alert">
          {error || '本次审阅已超过 15 分钟，请重新核对版本。'}
        </p>
      )}
    </Modal>
  )
}
