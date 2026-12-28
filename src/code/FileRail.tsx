import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Files,
  FilePlus2,
  Folder,
  History,
  RefreshCw,
  Replace,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { Confirm, IconButton } from '../ui/primitives'
import type { Checkpoint, FindResult, ProjectFile } from './contracts'
import type { Review } from './Review'
import type { CodeWorkspace, CodeState } from './workspace'
import { languageName } from './syntax'

export type Section = 'files' | 'search' | 'history'
type Open = (path: string, line?: number, column?: number) => void
interface Props {
  workspace: CodeWorkspace
  state: CodeState
  section: Section
  switchTo: (next: Section) => void
  open: Open
  close: () => void
  create: () => void
  review: (item: Review) => void
  openTask?: (runId: string) => void
}

function treeOf(files: ProjectFile[]) {
  const entries = new Map<string, { path: string; name: string; depth: number; folder: boolean }>()
  for (const file of files) {
    const parts = file.path.split('/')
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join('/')
      if (!entries.has(path))
        entries.set(path, { path, name: parts[i], depth: i, folder: i < parts.length - 1 })
    }
  }
  return [...entries.values()].sort((a, b) => {
    const left = a.path.split('/'),
      right = b.path.split('/')
    const n = Math.min(left.length, right.length)
    for (let i = 0; i < n; i++) {
      if (left[i] === right[i]) continue
      const af = a.folder || i < left.length - 1,
        bf = b.folder || i < right.length - 1
      if (af !== bf) return af ? -1 : 1
      return left[i].localeCompare(right[i])
    }
    return left.length - right.length
  })
}

export function FileMark({ path }: { path: string }) {
  const language = languageName(path)
  const short: Record<string, string> = {
    JavaScript: 'JS',
    TypeScript: 'TS',
    HTML: '<>',
    CSS: '#',
    Python: 'Py',
    JSON: '{}',
    Markdown: 'M↓',
  }
  return (
    <span className="lyc-file-mark" data-language={language}>
      {short[language] ?? '·'}
    </span>
  )
}

function ProjectFiles({ state, workspace, create, open }: Props) {
  const [collapsed, fold] = useState(new Set<string>())
  const [query, find] = useState('')
  const tree = useMemo(() => {
    const rows = [...state.files]
    for (const tab of state.tabs) if (!tab.base) rows.push({ path: tab.path, size: 0, modified: 0 })
    return treeOf(rows)
  }, [state.files, state.tabs])
  const needle = query.trim().toLocaleLowerCase()
  const visible = tree.filter((item) => {
    if (needle) return !item.folder && item.path.toLocaleLowerCase().includes(needle)
    const parts = item.path.split('/')
    for (let i = 1; i < parts.length; i++) if (collapsed.has(parts.slice(0, i).join('/'))) return false
    return true
  })
  return (
    <>
      <div className="lyc-rail-row">
        <input
          aria-label="按文件名查找"
          className="lyc-input"
          placeholder="筛选文件"
          value={query}
          onChange={(e) => find(e.currentTarget.value)}
        />
        <IconButton icon={FilePlus2} size={16} label="新建文件" onClick={create} />
        <IconButton
          icon={RefreshCw}
          size={15}
          label="刷新目录"
          onClick={() => void workspace.refresh().catch((error) => workspace.notice(error))}
        />
      </div>
      <div className="lyc-rail-body">
        {visible.map((item) => {
          const shut = collapsed.has(item.path)
          return (
            <button
              key={item.path}
              type="button"
              className="lyc-file-row"
              data-code-file={item.path}
              data-active={state.active === item.path}
              aria-expanded={item.folder ? !shut : undefined}
              title={item.path}
              style={{ paddingInlineStart: 8 + (needle ? 0 : Math.min(item.depth, 8) * 13) }}
              onClick={() => {
                if (!item.folder) {
                  open(item.path)
                  return
                }
                const next = new Set(collapsed)
                if (shut) next.delete(item.path)
                else next.add(item.path)
                fold(next)
              }}
            >
              {item.folder ? (
                <>
                  {shut ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <Folder size={14} />
                </>
              ) : (
                <FileMark path={item.path} />
              )}
              <span>{needle ? item.path : item.name}</span>
              {workspace.isDirty(item.path) && <i className="lyc-dot" />}
            </button>
          )
        })}
        {!visible.length && (
          <p className="lyc-inset">{query ? '没有匹配的文件。' : '项目中没有可编辑的文本文件。'}</p>
        )}
        {state.truncated && <p className="lyc-inset">文件较多，已显示部分目录。</p>}
      </div>
    </>
  )
}

function ProjectSearch({ workspace, open, review, state }: Props) {
  const [query, find] = useState('')
  const [replacement, edit] = useState('')
  const [showReplacement, drop] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, present] = useState<FindResult>()
  const ticket = useRef(0)
  const lease = state.project!.lease
  useEffect(
    () => () => {
      ticket.current++
    },
    [],
  )
  async function search() {
    if (!query.trim() || busy) return
    const id = ++ticket.current
    setBusy(true)
    try {
      const rows = await workspace.find({ query, matchCase: true, limit: 160 }, lease)
      if (ticket.current === id) present(rows)
    } catch (reason) {
      workspace.notice(reason)
    } finally {
      setBusy(false)
    }
  }
  async function replace() {
    if (!result?.hits.length || busy) return
    const id = ticket.current
    const paths = [...new Set(result.hits.map((hit) => hit.path))]
    if (paths.length > 30) throw new Error('匹配文件超过 30 个，请缩小搜索范围。')
    setBusy(true)
    try {
      const files = []
      for (const path of paths) {
        if (id !== ticket.current) return
        if (workspace.isDirty(path)) throw new Error('请先保存 ' + path + ' 的修改。')
        const current = await workspace.read(path, lease)
        const text = current.text.replaceAll(query.trim(), () => replacement)
        files.push({ path, text, previous: current.version })
      }
      const plan = await workspace.prepare('替换匹配文件中的全部出现项', files, undefined, lease)
      if (id === ticket.current) review({ plan, editor: false })
      else await workspace.discard(plan)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <form
        className="lyc-search-form"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <div className="lyc-rail-row">
          <input
            className="lyc-input"
            autoFocus
            placeholder="区分大小写"
            aria-label="搜索已保存的源码"
            value={query}
            onChange={(e) => {
              find(e.currentTarget.value)
              present(undefined)
              ticket.current++
            }}
          />
          <button
            className="lyc-icon"
            type="submit"
            title="查找"
            aria-label="查找"
            disabled={!query.trim() || busy}
          >
            <Search />
          </button>
          <IconButton
            icon={Replace}
            size={16}
            label="展开替换"
            active={showReplacement}
            onClick={() => drop(!showReplacement)}
          />
        </div>
        {showReplacement && (
          <div className="lyc-rail-row">
            <input
              className="lyc-input"
              aria-label="替换为"
              placeholder="替换为"
              value={replacement}
              onChange={(e) => edit(e.currentTarget.value)}
            />
            <button
              type="button"
              className="lyc-button"
              disabled={busy || !result?.hits.length}
              onClick={() => void replace().catch((error) => workspace.notice(error))}
            >
              审阅
            </button>
          </div>
        )}
        <p>
          {busy
            ? '正在读取…'
            : result
              ? `${result.hits.length} 处匹配 · 已查找 ${result.scanned} 个文件${result.truncated ? '（部分结果）' : ''}`
              : '仅查找已保存的文本内容。'}
        </p>
      </form>
      <div className="lyc-rail-body">
        {result?.hits.map((hit) => (
          <button
            className="lyc-match"
            key={hit.path + ':' + hit.line}
            onClick={() => open(hit.path, hit.line, hit.column)}
          >
            <b>
              {hit.path} · {hit.line}
            </b>
            <span>{hit.snippet.trim()}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function Changes({ state, open, workspace, openTask }: Props) {
  const [pending, ask] = useState<Checkpoint>()
  return (
    <div className="lyc-rail-body">
      {!state.history.length && (
        <p className="lyc-inset">每次保存或提交后，会在这里保留可撤销的变更记录。</p>
      )}
      {state.history.map((row) => (
        <article className="lyc-checkpoint" key={row.id} data-code-change={row.id}>
          <small>
            {new Date(row.at).toLocaleString()} {row.undone ? '· 已撤销' : ''}
          </small>
          <b>{row.title}</b>
          {row.paths.map((path) => (
            <button
              key={path}
              disabled={!state.files.some((file) => file.path === path)}
              onClick={() => open(path)}
            >
              {path}
            </button>
          ))}
          <div>
            {!row.undone && (
              <button className="lyc-button" disabled={state.writing} onClick={() => ask(row)}>
                <Undo2 />
                撤销
              </button>
            )}
            {row.runId && openTask && (
              <button className="lyc-button" onClick={() => openTask(row.runId!)}>
                原任务
                <ArrowUpRight />
              </button>
            )}
          </div>
        </article>
      ))}
      {pending && (
        <Confirm
          title="撤销本次变更"
          action="撤销变更"
          close={() => ask(undefined)}
          confirm={async () => {
            await workspace.undo(pending.id)
          }}
        >
          将还原修改前的版本，并移除本次新建的文件。已在外部改动的文件不会被覆盖。
          <pre className="lyc-readout">{pending.paths.join('\n')}</pre>
        </Confirm>
      )}
    </div>
  )
}

export function FileRail(props: Props) {
  return (
    <aside className="lyc-rail" aria-label="项目文件">
      <div className="lyc-rail-top">
        {(
          [
            ['files', '文件', Files],
            ['search', '搜索', Search],
            ['history', '变更', History],
          ] as const
        ).map(([id, title, Icon]) => (
          <button
            key={id}
            aria-pressed={props.section === id}
            onClick={() => props.switchTo(id)}
            title={title}
          >
            <Icon size={15} />
            {title}
          </button>
        ))}
        <IconButton icon={X} size={14} label="收起文件栏" onClick={props.close} />
      </div>
      {props.section === 'files' ? (
        <ProjectFiles {...props} />
      ) : props.section === 'search' ? (
        <ProjectSearch {...props} />
      ) : (
        <Changes {...props} />
      )}
    </aside>
  )
}
