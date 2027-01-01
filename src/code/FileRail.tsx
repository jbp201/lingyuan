import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Files,
  FilePlus2,
  FileClock,
  FileSearch,
  Folder,
  History,
  RefreshCw,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { Confirm, IconButton } from '../ui/primitives'
import type { Checkpoint, ProjectFile } from './contracts'
import type { CodeWorkspace, CodeState } from './workspace'
import { dirty } from './workspace'
import { ProjectSearch, type SearchFocus } from './find/ProjectSearch'
import { languageName } from './syntax'
import { GitChanges } from './GitChanges'
import { CompareModal, type Comparison } from './DiffView'
import { fileDiff } from './patch'
import type { ChangePart } from './context-parts'
import type { TimelineRequest } from './FileTimeline'
import { MapEntry } from './map/Entry'

export type Section = 'files' | 'search' | 'history'
type Open = (path: string, line?: number, column?: number, length?: number, expected?: string) => void
interface Props {
  workspace: CodeWorkspace
  state: CodeState
  section: Section
  searchFocus?: SearchFocus
  switchTo: (next: Section) => void
  open: Open
  close: () => void
  create: () => void
  timeline: (request: TimelineRequest) => void
  openTask?: (runId: string) => void
  stageChange?: (part: ChangePart) => void
  quick: () => void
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

function ProjectFiles({ state, workspace, create, open, quick, section }: Props) {
  const [collapsed, fold] = useState(new Set<string>())
  const [query, find] = useState('')
  const selected = useRef<HTMLButtonElement>(null)
  const unsaved = state.tabs
    .filter((tab) => !tab.base)
    .map((tab) => tab.path)
    .join('\n')
  const tree = useMemo(() => {
    const rows = [...state.files]
    if (unsaved) for (const path of unsaved.split('\n')) rows.push({ path, size: 0, modified: 0 })
    return treeOf(rows)
  }, [state.files, unsaved])
  useEffect(() => {
    if (section === 'files') selected.current?.scrollIntoView({ block: 'nearest' })
  }, [state.active, section])
  const needle = query.trim().toLocaleLowerCase()
  const visible = useMemo(
    () =>
      tree.filter((item) => {
        if (needle) return !item.folder && item.path.toLocaleLowerCase().includes(needle)
        const parts = item.path.split('/')
        for (let i = 1; i < parts.length; i++) if (collapsed.has(parts.slice(0, i).join('/'))) return false
        return true
      }),
    [tree, needle, collapsed],
  )
  const changed = state.tabs
    .filter(dirty)
    .map((tab) => tab.path)
    .join('\n')
  const modified = useMemo(() => new Set(changed.split('\n')), [changed])
  const rows = useMemo(
    () =>
      visible.map((item) => {
        const shut = collapsed.has(item.path)
        return (
          <button
            key={item.path}
            ref={item.path === state.active ? selected : undefined}
            type="button"
            className="lyc-file-row"
            data-code-file={item.path}
            data-active={state.active === item.path}
            aria-expanded={item.folder ? !shut : undefined}
            title={item.path}
            style={{ paddingInlineStart: 8 + (needle ? 0 : Math.min(item.depth, 8) * 13) }}
            onClick={() => {
              if (!item.folder) return open(item.path)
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
            {modified.has(item.path) && <i className="lyc-dot" />}
          </button>
        )
      }),
    [visible, collapsed, state.active, needle, modified, open],
  )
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
        <IconButton icon={FileSearch} size={15} label="快速打开文件" onClick={quick} />
        <IconButton
          icon={RefreshCw}
          size={15}
          label="刷新目录"
          onClick={() => void workspace.refresh().catch((error) => workspace.notice(error))}
        />
      </div>
      <MapEntry workspace={workspace} state={state} open={open} />
      <div className="lyc-rail-body">
        {rows}
        {!visible.length && (
          <p className="lyc-inset">{query ? '没有匹配的文件。' : '项目中没有可编辑的文本文件。'}</p>
        )}
        {state.truncated && <p className="lyc-inset">文件较多，已显示部分目录。</p>}
      </div>
    </>
  )
}

function Changes({ state, open, workspace, openTask, stageChange, timeline }: Props) {
  const [pending, ask] = useState<Checkpoint>()
  const remaining = pending?.paths.filter((path) => !pending.undonePaths?.includes(path))
  const [shown, compare] = useState<Comparison>()
  const drafts = state.tabs.filter(dirty)
  const current = state.active ?? state.history[0]?.paths[0] ?? state.files[0]?.path
  async function view(row: Checkpoint, path: string) {
    const data = await workspace.backup(row.id, path)
    const locatable = data.current && !workspace.isDirty(path)
    compare({
      path,
      title: row.title,
      checkpoint: row.pending ? undefined : row.id,
      patch: fileDiff({ path, text: data.text, before: data.before, previous: null }),
      hint: row.pending
        ? '上次写入未确认完成。此处显示计划变更，请先核对磁盘文件。'
        : data.exact
          ? '此次保存前后的差异。' +
            (locatable ? '点击行号定位到当前文件。' : '文件已再次修改或有未保存的内容。')
          : '早期记录未保存写入后的版本。这里比较备份与当前磁盘内容。',
      locatable,
    })
  }
  return (
    <div className="lyc-rail-body">
      {current && (
        <button
          type="button"
          className="lyc-time-entry"
          aria-label="文件时间线"
          disabled={state.writing || state.running}
          title={current + ' · Ctrl+Alt+H'}
          onClick={() => timeline({ path: current })}
        >
          <FileClock size={17} />
          <span>
            <b>文件时间线</b>
            <small>对比版本，按片段恢复</small>
          </span>
          <ChevronRight size={14} />
        </button>
      )}
      {drafts.length > 0 && (
        <section className="lyc-drafts">
          <div className="lyc-changes-title">
            <FilePlus2 size={14} />
            <strong>编辑器草稿</strong>
            <small>{drafts.length}</small>
          </div>
          {drafts.map((tab) => (
            <button
              key={tab.path}
              className="lyc-path-diff"
              title={tab.path}
              onClick={() =>
                compare({
                  title: '未保存的编辑',
                  origin: 'editor',
                  path: tab.path,
                  hint: '相对打开时版本的变更。点击行号定位到草稿。',
                  patch: fileDiff({
                    path: tab.path,
                    previous: tab.base?.version ?? null,
                    before: tab.base?.text ?? null,
                    text: tab.text,
                  }),
                  locatable: true,
                })
              }
            >
              <b data-flag={tab.base ? 'M' : 'A'}>{tab.base ? 'M' : 'A'}</b>
              <span>{tab.path}</span>
              <ChevronRight size={13} />
            </button>
          ))}
        </section>
      )}
      {state.project?.kind === 'desktop' && (
        <GitChanges
          workspace={workspace}
          inventory={state.files}
          drafts={drafts.map((tab) => tab.path).join('\0')}
          blocked={state.writing || state.running}
          compare={compare}
          history={(path) => timeline({ path, git: true })}
        />
      )}
      <div className="lyc-changes-title">
        <History size={14} />
        <strong>本机备份</strong>
        <small>{state.history.length}</small>
      </div>
      {!state.history.length && (
        <p className="lyc-inset">
          在工作台保存文件后，这里会保留可撤销的本机备份。
          {state.project?.kind === 'desktop' ? '请在文件时间线查看本地 Git 版本。' : ''}
        </p>
      )}
      {state.history.map((row) => (
        <article className="lyc-checkpoint" key={row.id} data-code-change={row.id}>
          <small>
            {new Date(row.at).toLocaleString()}{' '}
            {row.undone
              ? '· 已撤销'
              : row.pending
                ? '· 上次写入待核对'
                : row.undonePaths?.length
                  ? '· 已退回 ' + row.undonePaths.length + ' 项'
                  : ''}
          </small>
          <b>{row.title}</b>
          {row.paths.map((path) => (
            <button
              className="lyc-path-diff"
              key={path}
              title={'查看本次变更 · ' + path}
              onClick={() => void view(row, path).catch((error) => workspace.notice(error))}
            >
              <span>
                {path}
                {row.undonePaths?.includes(path) ? ' · 已退回' : ''}
              </span>
              <ChevronRight size={13} />
            </button>
          ))}
          <div>
            {!row.undone && (
              <button className="lyc-button" disabled={state.writing} onClick={() => ask(row)}>
                <Undo2 />
                {row.undonePaths?.length ? '撤销其余文件' : '撤销'}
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
      {shown && (
        <CompareModal
          value={shown}
          open={open}
          close={() => compare(undefined)}
          stage={stageChange}
          timeline={() => {
            compare(undefined)
            timeline({
              path: shown.path,
              checkpoint: shown.origin === 'editor' ? 'saved' : shown.checkpoint,
              git: shown.origin === 'working' || shown.origin === 'staged',
            })
          }}
        />
      )}
      {pending && (
        <Confirm
          title="撤销本次变更"
          action="撤销变更"
          close={() => ask(undefined)}
          confirm={async () => {
            await workspace.undo(pending.id, state.project?.lease, remaining)
          }}
        >
          将还原修改前的版本，并移除本次新建的文件。已在外部改动的文件不会被覆盖。
          <pre className="lyc-readout">{remaining?.join('\n')}</pre>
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
            title={id === 'search' ? '项目查找 Ctrl+Shift+F · 替换 Ctrl+Shift+H' : title}
          >
            <Icon size={15} />
            {title}
          </button>
        ))}
        <IconButton icon={X} size={14} label="收起文件栏" onClick={props.close} />
      </div>
      <div className="lyc-rail-pane" hidden={props.section !== 'files'}>
        <ProjectFiles {...props} />
      </div>
      <div className="lyc-rail-pane" hidden={props.section !== 'search'}>
        <ProjectSearch key={props.state.project?.lease} {...props} />
      </div>
      <div className="lyc-rail-pane" hidden={props.section !== 'history'}>
        <Changes {...props} />
      </div>
    </aside>
  )
}
