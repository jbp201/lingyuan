import { useEffect, useRef, useState } from 'react'
import { ChevronRight, GitCommitHorizontal, GitMerge } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import type { CodeWorkspace } from '../workspace'
import type { HistoryRevision } from '../context-parts'
import type { CommitRow, RepositoryCommit, RepositoryPath } from './contracts'

export const pathLabel = { A: '新增', M: '修改', D: '删除' }
export const problem = (e: unknown) => (e instanceof Error ? e.message : '未能读取 Git 记录，请重新加载。')
const date = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
type Row = { page: string; index: number; item: CommitRow }

export function FileRows({
  files,
  show,
  disabled,
}: {
  files: RepositoryPath[]
  show: (row: RepositoryPath) => void
  disabled: boolean
}) {
  return (
    <div className="lyr-paths">
      {files.map((f) => (
        <button
          key={f.path}
          type="button"
          title={'查看差异 · ' + f.path}
          disabled={disabled}
          onClick={() => show(f)}
        >
          <span data-flag={f.status}>{pathLabel[f.status]}</span>
          <bdi>{f.path}</bdi>
          <ChevronRight size={14} />
        </button>
      ))}
    </div>
  )
}

export function History({
  workspace,
  lease,
  head,
  compare,
}: {
  workspace: CodeWorkspace
  lease: string
  head: string | null
  compare: (title: string, path: string, load: () => Promise<string>, revision: HistoryRevision) => void
}) {
  const [items, list] = useState<Row[]>([])
  const [query, filter] = useState('')
  const [next, cursor] = useState<string>()
  const [selected, select] = useState<Row>()
  const [commit, display] = useState<RepositoryCommit>()
  const [loading, wait] = useState(false)
  const [failure, warn] = useState('')
  const [detailIssue, issue] = useState('')
  const request = useRef(0)
  const panel = useRef<HTMLDivElement>(null)
  async function fetchPage(more?: string) {
    const serial = ++request.current
    wait(true)
    warn('')
    try {
      const page = await workspace.repositoryHistory(more, lease)
      if (serial !== request.current) return
      const rows = page.commits.map((item, index) => ({ item, page: page.id, index }))
      if (!more && rows.length && rows[0].item.head !== head)
        throw Error('当前分支已有新提交，请刷新仓库。')
      list((old) => (more ? [...old, ...rows] : rows))
      cursor(page.cursor)
      if (!more) select(rows[0])
    } catch (e) {
      if (serial === request.current) warn(problem(e))
    } finally {
      if (serial === request.current) wait(false)
    }
  }
  useEffect(() => {
    if (head) void fetchPage()
    return () => {
      request.current++
    }
  }, [lease, head])
  useEffect(() => {
    display(undefined)
    issue('')
    if (!selected) return
    let valid = true
    void workspace
      .repositoryCommit(selected.page, selected.index, lease)
      .then((value) => {
        if (!valid) return
        display(value)
        if (panel.current) panel.current.scrollTop = 0
      })
      .catch((e) => {
        if (valid) issue(problem(e))
      })
    return () => {
      valid = false
    }
  }, [selected, workspace, lease])
  if (!head)
    return (
      <div className="lyr-blank">
        <GitCommitHorizontal size={28} />
        <strong>还没有提交</strong>
        <p>在「变更」中暂存并提交文件后，就能在这里查看版本。</p>
      </div>
    )
  const needle = query.trim().toLowerCase()
  const rows = items.filter(
    ({ item }) =>
      !needle || [item.head, item.author, item.subject].some((text) => text.toLowerCase().includes(needle)),
  )
  const focus = selected?.item.head === commit?.head ? commit : undefined
  return (
    <div className="lyr-split lyr-history">
      <div className="lyr-index">
        <input
          className="lyc-input"
          type="search"
          placeholder="查找已载入的提交"
          aria-label="筛选提交历史"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <small>当前分支 · 已载入 {items.length} 条</small>
        {rows.map((row) => {
          const c = row.item
          const Icon = c.parents.length > 1 ? GitMerge : GitCommitHorizontal
          return (
            <button
              type="button"
              className="lyr-commit-row"
              key={c.head}
              aria-pressed={selected === row}
              onClick={() => select(row)}
            >
              <Icon size={16} />
              <span>
                <strong>{c.subject}</strong>
                <small>
                  {c.author} · {date(c.at)}
                </small>
                <code>{c.short}</code>
              </span>
            </button>
          )
        })}
        {!rows.length && !loading && !failure && <p>没有匹配的提交。</p>}
        {loading ? (
          <Spinner />
        ) : (
          next && (
            <button className="text-btn" type="button" onClick={() => void fetchPage(next)}>
              载入更早的提交
            </button>
          )
        )}
        {failure && <p role="alert">{failure}</p>}
      </div>
      <div className="lyr-content" ref={panel}>
        {detailIssue ? (
          <p role="alert">{detailIssue}</p>
        ) : selected && focus ? (
          <>
            <h3>{focus.subject}</h3>
            <small>
              {focus.author} · {date(focus.at)}
            </small>
            <code className="lyr-oid" title="提交 ID">
              {focus.head}
            </code>
            {focus.body && <pre className="lyr-body">{focus.body}</pre>}
            <div className="lyr-caption">
              <strong>变更文件 · {focus.files.length}</strong>
              {focus.parents.length > 1 && <span>合并提交 · 对比第一父提交</span>}
              {focus.parents.length === 0 && <span>初始快照</span>}
            </div>
            <FileRows
              files={focus.files}
              disabled={false}
              show={(file) =>
                compare(
                  '提交 ' + focus.short,
                  file.path,
                  () => workspace.repositoryPatch(selected.page, selected.index, file.path, lease),
                  { head: focus.head, parent: focus.parents[0] },
                )
              }
            />
            {(focus.skipped > 0 || focus.truncated) && (
              <small>
                {focus.skipped > 0 && '略去 ' + focus.skipped + ' 个私密或不支持的路径。'}
                {focus.truncated && '仅显示前 1,200 项。'}
              </small>
            )}
            {!focus.files.length && !focus.skipped && <p>本次没有文件内容差异。</p>}
          </>
        ) : selected ? (
          <Spinner />
        ) : null}
      </div>
    </div>
  )
}
