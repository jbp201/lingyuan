import { memo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, GitBranch, GitCommitHorizontal, RefreshCw, RotateCcw, X } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import type { GitFile, GitLayer, GitSummary, GitIntent, GitPlan, GitReceipt, GitMessage } from './contracts'
import type { CodeState, CodeWorkspace } from './workspace'
import type { Comparison } from './DiffView'
import { MAX_EDITS } from './files'
import { GitReview } from './GitReview'
import { HunkReview } from './hunks/HunkReview'
import './git-review.css'

type Props = {
  inventory: CodeState['files']
  drafts: string
  blocked: boolean
  workspace: CodeWorkspace
  compare: (view: Comparison) => void
  history: (path: string) => void
  repository?: GitSummary
  reload?: () => Promise<void>
}
const captions: Record<GitLayer, string> = { working: '未暂存', staged: '已暂存', untracked: '未跟踪' }
const statusNames: Record<string, string> = {
  '?': '未跟踪',
  M: '已修改',
  A: '已添加',
  D: '已删除',
  T: '类型变更',
  U: '冲突',
}
const code = (file: GitFile, layer: GitLayer) => (layer === 'staged' ? file.index : file.work)
const pickable = (file: GitFile) => /^[.AMD?]$/.test(file.index) && /^[.AMD?]$/.test(file.work)
const receiptNames = {
  stage: '已暂存',
  unstage: '已取消暂存',
  commit: '已在本地提交',
  undoIndex: '已还原暂存区',
}
type Selection = { kind: 'stage' | 'unstage'; paths: Set<string> }

export const GitChanges = memo(function GitChanges({
  inventory,
  drafts,
  blocked,
  workspace,
  compare,
  history,
  repository,
  reload,
}: Props) {
  const [snapshot, store] = useState<{ data: GitSummary; files: CodeState['files'] }>()
  const [filter, find] = useState('')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [selected, pick] = useState<Selection>()
  const [review, show] = useState<{ intent: GitIntent; plan: GitPlan }>()
  const Reviewer = review?.plan.blocks ? HunkReview : GitReview
  const [receipt, report] = useState<GitReceipt>()
  const [collapsed, collapse] = useState(false)
  const [lastFile, storeFile] = useState<string>()
  useEffect(() => {
    if (!receipt?.undoIndex || !receipt.undoExpires) return
    const timer = setTimeout(
      () =>
        report((current) =>
          current === receipt
            ? {
                ...receipt,
                undoIndex: undefined,
                notice: '上次暂存操作的还原时限已到，请重新核对暂存区。',
              }
            : current,
        ),
      Math.max(0, receipt.undoExpires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [receipt])
  const [draft, remember] = useState<GitMessage>()
  const pending = useRef(false)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (error || receipt)
      panel.current
        ?.querySelector(error ? '.lyc-error' : '.lyc-git-receipt')
        ?.scrollIntoView({ block: 'nearest' })
  }, [error, receipt])
  const status = repository ?? snapshot?.data
  useEffect(() => {
    if (repository) pick(undefined)
  }, [repository])
  const needle = filter.trim().toLowerCase()
  const files = status?.files.filter((file) => file.path.toLowerCase().includes(needle)) ?? []
  const dirty = new Set(drafts ? drafts.split('\0') : [])
  const locks = busy || blocked
  const stagedCount = status?.files.filter((file) => file.index !== '.').length ?? 0
  const groups: Record<GitLayer, GitFile[]> = {
    staged: files.filter((file) => file.index !== '.'),
    working: files.filter((file) => file.work !== '.' && file.work !== '?'),
    untracked: files.filter((file) => file.work === '?'),
  }
  async function read(work: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    working(true)
    warn('')
    try {
      await work()
    } catch (error) {
      warn(error instanceof Error ? error.message : 'Git 不可用，仍可使用本机备份。')
    } finally {
      pending.current = false
      working(false)
    }
  }
  function load() {
    void read(async () => {
      if (reload) await reload()
      else store({ data: await workspace.gitStatus(), files: inventory })
      pick(undefined)
    })
  }
  function prepare(intent: GitIntent) {
    if (locks) return
    void read(async () => {
      const plan = await workspace.prepareGit(intent)
      show({ intent, plan })
    })
  }
  function completed(result: GitReceipt, plan: GitPlan) {
    show(undefined)
    report(result)
    collapse(false)
    storeFile(result.kind === 'commit' ? plan.files.find((file) => file.after !== null)?.path : undefined)
    if (result.kind === 'commit') remember(undefined)
    pick(undefined)
    find('')
    load()
  }
  function toggle(kind: Selection['kind'], items: GitFile[]) {
    if (locks || (selected && selected.kind !== kind)) return
    const paths = new Set(selected?.paths)
    const remove = items.every((file) => paths.has(file.path))
    for (const file of items) {
      if (remove) paths.delete(file.path)
      else paths.add(file.path)
    }
    warn('')
    pick(paths.size ? { kind, paths } : undefined)
  }
  function inspect(file: GitFile, layer: GitLayer) {
    void read(async () => {
      const view = await workspace.gitPatch(file.path, layer)
      const dirty = workspace.isDirty(file.path)
      const locatable = !view.deleted && !dirty && !(layer === 'staged' && file.work !== '.')
      const range =
        layer === 'untracked' ? '新文件' : layer === 'staged' ? 'HEAD 与暂存区' : '暂存区与工作区'
      compare({
        path: file.path,
        origin: layer,
        title: captions[layer] + ' · ' + statusNames[code(file, layer)],
        patch: view.patch,
        hint:
          range +
          (dirty
            ? ' · 本次差异不包含未保存草稿。'
            : !locatable
              ? ' · 当前文件与此版本不同。'
              : ' · 点击行号在编辑器中定位。'),
        locatable,
      })
    })
  }
  return (
    <section className="lyc-git" ref={panel}>
      {!repository && (
        <div className="lyc-changes-title">
          <GitBranch size={15} />
          <strong title={status?.branch}>{status?.branch || 'Git 变更'}</strong>
          <button
            type="button"
            className="text-btn"
            disabled={locks}
            aria-label="查看 Git 仓库"
            onClick={() => workspace.showRepository()}
          >
            仓库
          </button>
          {busy ? (
            <Spinner />
          ) : (
            status && (
              <IconButton
                label="刷新 Git 状态"
                icon={RefreshCw}
                size={14}
                disabled={locks}
                onClick={load}
              />
            )
          )}
        </div>
      )}
      {!status ? (
        <button
          className="lyc-button"
          onClick={load}
          disabled={locks}
          title="仅查询已打开项目的分支与文件变更，不提交或拉取"
        >
          读取 Git 状态
        </button>
      ) : (
        <>
          <div className="lyc-git-caption">
            {status.files.length} 个文件 · 已保存内容
            {!!(status.ahead || status.behind) && (
              <span>
                ↑{status.ahead} ↓{status.behind}
              </span>
            )}
          </div>
          {!repository && snapshot?.files !== inventory && (
            <button className="text-btn" disabled={locks} onClick={load}>
              目录已刷新，重新读取 Git
            </button>
          )}
          {receipt && (
            <div className="lyc-git-receipt" role="status">
              {(!collapsed || !receipt.undoIndex) && (
                <header>
                  <Check size={14} />
                  <b>
                    {receiptNames[receipt.kind]} · {receipt.count} 个文件
                    {receipt.selectedBlocks ? ' · ' + receipt.selectedBlocks + ' 块' : ''}
                  </b>
                  <IconButton
                    icon={X}
                    label={receipt.undoIndex ? '折叠 Git 操作结果' : '关闭 Git 操作结果'}
                    size={13}
                    onClick={() => (receipt.undoIndex ? collapse(true) : report(undefined))}
                  />
                </header>
              )}
              {receipt.kind === 'commit' && (
                <>
                  <code title={receipt.head ?? undefined}>
                    {receipt.branch} · {receipt.head?.slice(0, 12)}
                  </code>
                  <p>尚未推送。需要回退时请另建回退提交。</p>
                  {lastFile && (
                    <button
                      type="button"
                      className="text-btn"
                      title={lastFile}
                      disabled={locks}
                      onClick={() => history(lastFile)}
                    >
                      查看文件历史
                    </button>
                  )}
                </>
              )}
              {receipt.undoIndex && (
                <>
                  <button
                    className="text-btn"
                    type="button"
                    disabled={locks || !!selected}
                    onClick={() => prepare({ kind: 'undoIndex', token: receipt.undoIndex! })}
                  >
                    <RotateCcw size={13} />
                    还原暂存操作
                  </button>
                  {!collapsed && <p>15 分钟内可还原。关闭项目、再次整理暂存区或切换分支后失效。</p>}
                </>
              )}
              {receipt.notice && <p>{receipt.notice}</p>}
            </div>
          )}
          {status.files.length > 8 && (
            <input
              aria-label="筛选 Git 变更"
              className="lyc-input"
              placeholder="筛选变更"
              value={filter}
              onChange={(event) => find(event.target.value)}
            />
          )}
          {selected ? (
            <div className="lyc-git-controls">
              <button
                className="lyc-button lyc-primary"
                disabled={locks || selected.paths.size > MAX_EDITS}
                onClick={() => prepare({ kind: selected.kind, paths: [...selected.paths] })}
              >
                {selected.kind === 'stage' ? '审阅暂存' : '审阅取消暂存'} · {selected.paths.size}
              </button>
              <IconButton
                icon={X}
                label="清空 Git 选择"
                size={14}
                disabled={locks}
                onClick={() => pick(undefined)}
              />
              {selected.paths.size > MAX_EDITS && <small>一次最多选择 {MAX_EDITS} 个文件。</small>}
              {needle && <small>筛选前的选择也会保留。</small>}
            </div>
          ) : (
            <button
              type="button"
              className="lyc-button lyc-git-commit"
              title="重新核对完整暂存区，仅提交到本地分支"
              disabled={locks || (!stagedCount && !status.truncated && !status.skipped)}
              onClick={() => prepare({ kind: 'commit' })}
            >
              <GitCommitHorizontal size={16} />
              审阅并提交{stagedCount ? ' · ' + stagedCount : ''}
            </button>
          )}
          {!!draft?.subject && !selected && (
            <small className="lyc-git-hint">本次会话已保留提交说明草稿。</small>
          )}
          {error && (
            <p className="lyc-error" role="alert">
              {error}
            </p>
          )}
          {!status.files.length && !status.skipped && !status.truncated && (
            <p className="lyc-inset">当前可查看的文件中没有 Git 变更。</p>
          )}
          {!!status.files.length && needle && !files.length && (
            <p className="lyc-inset">没有匹配的文件。</p>
          )}
          {(['working', 'staged', 'untracked'] as GitLayer[]).map((layer) => {
            const list = groups[layer]
            if (!list.length) return null
            const kind = layer === 'staged' ? 'unstage' : 'stage'
            const action = kind === 'stage' ? '暂存' : '取消暂存'
            const enabled = list.filter(pickable)
            const disabled = locks || (!!selected && selected.kind !== kind)
            const chosen = selected?.kind === kind ? selected.paths : undefined
            const all = !!chosen && enabled.every((row) => chosen.has(row.path))
            return (
              <details key={layer} open>
                <summary>
                  {captions[layer]} · {list.length}
                  {enabled.length > 1 && (
                    <button
                      type="button"
                      className="lyc-git-all"
                      disabled={disabled}
                      aria-label={(all ? '取消全选' : '全选') + captions[layer] + '文件'}
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        toggle(kind, enabled)
                      }}
                    >
                      {all ? '取消全选' : '全选'}
                    </button>
                  )}
                </summary>
                {list.map((file) => (
                  <div key={file.path} className="lyc-git-file">
                    <label title={disabled && !locks ? '请先完成或清空当前选择' : action + '此文件'}>
                      <input
                        type="checkbox"
                        aria-label={action + ' ' + file.path}
                        disabled={disabled || !pickable(file)}
                        checked={chosen?.has(file.path) ?? false}
                        onChange={() => toggle(kind, [file])}
                      />
                    </label>
                    <button
                      className="lyc-path-diff"
                      disabled={locks}
                      data-git-layer={layer}
                      data-git-path={file.path}
                      onClick={() => inspect(file, layer)}
                      title={file.path + ' · ' + statusNames[code(file, layer)]}
                    >
                      <b data-flag={code(file, layer)}>{code(file, layer)}</b>
                      <span>{file.path}</span>
                      {dirty.has(file.path) && <small>有草稿</small>}
                      <ChevronRight size={13} />
                    </button>
                    {code(file, layer) === 'M' && pickable(file) && (
                      <button
                        className="lyg-pick"
                        type="button"
                        title={
                          selected && (!chosen || chosen.size !== 1 || !chosen.has(file.path))
                            ? '请先清空整文件选择'
                            : '按块' + action
                        }
                        aria-label={'按块' + action + ' ' + file.path}
                        disabled={
                          disabled ||
                          (!!selected && (selected.paths.size !== 1 || !selected.paths.has(file.path)))
                        }
                        onClick={() => prepare({ kind, paths: [file.path], byBlock: true })}
                      >
                        按块
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )
          })}
          {(status.truncated || !!status.skipped) && (
            <p className="lyc-inset">
              {status.skipped > 0 ? '已略去 ' + status.skipped + ' 个私密或不支持的路径。' : ''}
              {status.truncated ? '仅显示前 1,200 个文件。' : ''}
              提交时会另行核对完整暂存区。
            </p>
          )}
          {!!status.files.length && (
            <small className="lyc-git-hint">勾选整文件，或点「按块」挑选修改。点路径查看差异。</small>
          )}
        </>
      )}
      {!status && error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
      {/* The file rail can be hidden when a desktop window narrows. Keep its
          active modal outside the rail so review and dismissal stay usable. */}
      {review &&
        createPortal(
          <Reviewer
            initial={review.plan}
            intent={review.intent}
            workspace={workspace}
            draft={draft}
            dismiss={(value) => {
              if (value) remember(value)
              show(undefined)
            }}
            applied={completed}
          />,
          panel.current?.closest('.lyc-root') ?? document.body,
        )}
    </section>
  )
})
