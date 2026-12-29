import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  FileClock,
  FileText,
  GitCommitHorizontal,
  History,
  RefreshCw,
  Search,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { BackupView, Checkpoint, GitFileHistory } from './contracts'
import { dirty, type CodeState, type CodeWorkspace, type TimelineSnapshot } from './workspace'
import { RevisionChanges } from './TimelineReview'
import './timeline.css'

export type TimelineRequest = { path: string; git?: boolean; checkpoint?: string }
type Props = {
  workspace: CodeWorkspace
  state: CodeState
  request: TimelineRequest
  close: () => void
  staged: () => void
}
type Item = { key: string; title: string; at: number } & (
  | { kind: 'saved' }
  | { kind: 'backup'; record: Checkpoint; sequence: number; returned: boolean }
  | { kind: 'git'; id: string; index: number; short: string }
)
type VersionData = { key: string; before: string | null; after: string | null }
const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
const stamp = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})
const time = (at: number) => (Number.isFinite(at) ? stamp.format(at) : '')
const shortTime = (at: number) => time(at).slice(5)

function PathPicker({
  state,
  path,
  select,
  close,
}: {
  state: CodeState
  path: string
  select: (path: string) => void
  close: () => void
}) {
  const [query, search] = useState('')
  const [limit, more] = useState(70)
  const field = useRef<HTMLInputElement>(null)
  const files = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of state.history)
      if (!row.pending) for (const name of row.paths) counts.set(name, (counts.get(name) ?? 0) + 1)
    const open = new Set(state.tabs.filter(dirty).map((tab) => tab.path))
    const names = new Set([
      path,
      ...state.tabs.map((tab) => tab.path),
      ...counts.keys(),
      ...state.files.map((file) => file.path),
    ])
    return [...names].map((name) => ({ name, count: counts.get(name) ?? 0, edited: open.has(name) }))
  }, [state.history, state.tabs, state.files, path])
  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/)
    return files.filter((file) => terms.every((word) => file.name.toLowerCase().includes(word)))
  }, [files, query])
  useEffect(() => {
    if (matchMedia('(pointer:fine)').matches) field.current?.focus({ preventScroll: true })
  }, [])
  return (
    <Modal
      title="选择文件"
      close={close}
      extra="lyc-modal lyc-time-picker"
      hint="可查看项目中的文件、编辑器草稿和有本机备份的路径。"
    >
      <div className="search-box">
        <Search size={15} />
        <input
          ref={field}
          aria-label="筛选历史文件"
          value={query}
          placeholder="文件名或相对路径"
          maxLength={200}
          onChange={(event) => {
            search(event.currentTarget.value)
            more(70)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches[0]) {
              event.preventDefault()
              select(matches[0].name)
            }
          }}
        />
      </div>
      <div className="lyc-time-filelist">
        {matches.slice(0, limit).map((item) => (
          <button
            type="button"
            key={item.name}
            title={item.name}
            data-time-path={item.name}
            aria-pressed={item.name === path}
            onClick={() => select(item.name)}
          >
            <FileText size={15} />
            <span>{item.name}</span>
            {item.edited && <small>草稿</small>}
            {!!item.count && <small>{item.count} 次</small>}
            {item.name === path && <Check size={15} />}
          </button>
        ))}
        {!matches.length && <p className="lyc-inset">没有匹配的文件。</p>}
        {matches.length > limit && (
          <button type="button" className="text-btn" onClick={() => more(limit + 70)}>
            显示更多 · 还有 {matches.length - limit} 项
          </button>
        )}
      </div>
    </Modal>
  )
}

function VersionList({
  items,
  current,
  select,
}: {
  items: Item[]
  current: string
  select: (key: string) => void
}) {
  const [query, search] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const term = query.trim().toLowerCase()
  const rows = term
    ? items.filter((row) =>
        [row.title, time(row.at), row.kind === 'git' ? row.short : '']
          .join(' ')
          .toLowerCase()
          .includes(term),
      )
    : items
  useEffect(() => {
    const button = selected.current
    if (button && list.current)
      list.current.scrollTop = Math.max(0, button.offsetTop - list.current.clientHeight / 3)
  }, [current])
  return (
    <div className="lyc-time-list">
      {items.length > 5 && (
        <div className="search-box">
          <Search size={14} />
          <input
            aria-label="搜索版本"
            placeholder="搜索版本"
            value={query}
            maxLength={120}
            onChange={(event) => search(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && rows[0]) {
                event.preventDefault()
                select(rows[0].key)
              }
            }}
          />
        </div>
      )}
      <div ref={list}>
        {rows.map((row) => {
          const Icon = row.kind === 'git' ? GitCommitHorizontal : row.kind === 'saved' ? FileText : History
          const active = current === row.key
          return (
            <button
              key={row.key}
              type="button"
              aria-pressed={active}
              title={row.title + ' · ' + time(row.at)}
              ref={active ? selected : undefined}
              data-time-id={row.key}
              data-time-source={row.kind}
              onClick={() => select(row.key)}
            >
              <Icon size={16} />
              <span>
                <time>{shortTime(row.at)}</time>
                <b>{row.title}</b>
                {row.kind === 'backup' && (
                  <small>
                    记录 {row.sequence} · {row.record.paths.length} 个文件
                    {row.returned ? ' · 已撤销' : ''}
                  </small>
                )}
                {row.kind === 'git' && <small>{row.short}</small>}
              </span>
            </button>
          )
        })}
        {!rows.length && <p className="lyc-inset">没有匹配的记录。</p>}
      </div>
    </div>
  )
}

type BodyProps = Pick<Props, 'workspace' | 'staged' | 'request'> & {
  snapshot: TimelineSnapshot
  refresh: () => void
}
type SelectedProps = BodyProps & { item: Item }

function LoadedVersion({
  item,
  data,
  snapshot,
  workspace,
  staged,
  refresh,
}: SelectedProps & { data: VersionData }) {
  const [before, select] = useState(
    data.before !== null &&
      (data.after === null || data.after === snapshot.current || data.after === snapshot.saved?.text),
  )
  const text = before ? data.before : data.after
  const title =
    item.kind === 'git'
      ? 'Git ' + item.short
      : item.kind === 'saved'
        ? '已保存版'
        : time(item.at) + (before ? ' 写入前' : ' 写入后')
  const key = item.key + (before ? '-before' : '-after')
  return (
    <>
      {item.kind === 'backup' && (
        <div className="lyc-time-moment" role="group" aria-label="选择备份时点">
          <button
            type="button"
            disabled={data.before === null}
            aria-pressed={before}
            onClick={() => select(true)}
          >
            写入前
          </button>
          <button
            type="button"
            disabled={data.after === null}
            aria-pressed={!before}
            onClick={() => select(false)}
          >
            写入后
          </button>
          {data.before === null ? (
            <small>当时新建了文件</small>
          ) : data.after === null ? (
            <small>只有写入前的准确备份</small>
          ) : null}
        </div>
      )}
      {text === null ? (
        <p className="lyc-inset">此处没有可核实的文件版本，请选择其他记录。</p>
      ) : (
        <RevisionChanges
          key={key}
          snapshot={snapshot}
          source={{ key, title, text }}
          workspace={workspace}
          staged={staged}
          refresh={refresh}
        />
      )}
    </>
  )
}

function SelectedVersion(props: SelectedProps) {
  const { item, snapshot, workspace } = props
  const [data, load] = useState<VersionData>()
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    const { lease, path } = snapshot
    const source = async () => {
      try {
        workspace.assertCurrent(lease)
        let before: string | null = null,
          after: string | null = null
        if (item.kind === 'saved') after = snapshot.saved?.text ?? null
        else if (item.kind === 'git') {
          const file = await workspace.gitFileSnapshot(path, item.id, item.index, lease)
          if (file.path !== path) throw new Error('Git 文件路径已变，请重新读取。')
          after = file.text
        } else {
          const file: BackupView = await workspace.backup(item.record.id, path, lease)
          if (file.path !== path) throw new Error('备份路径已变，请重新读取。')
          before = file.before
          // Some older backups use the current disk text as an approximate
          // display fallback. Never present that fallback as a saved version.
          if (file.exact) after = file.text
        }
        workspace.assertCurrent(lease)
        if (active) load({ key: item.key, before, after })
      } catch (reason) {
        if (active) warn(message(reason))
      }
    }
    const timer = setTimeout(() => void source(), item.kind === 'git' ? 95 : 0)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [item, snapshot, workspace])
  if (error)
    return (
      <p role="alert" className="lyc-error">
        {error}
      </p>
    )
  if (!data || data.key !== item.key)
    return (
      <div className="lyc-time-empty" role="status">
        <Spinner />
        正在读取所选版本…
      </div>
    )
  return <LoadedVersion {...props} data={data} />
}

function TimelineBody(props: BodyProps) {
  const { workspace, snapshot, request } = props
  const desktop = workspace.project?.kind === 'desktop'
  const local = useMemo(() => {
    const rows: Item[] = snapshot.history
      .filter((row) => !row.pending)
      .map((record, index, records) => ({
        kind: 'backup',
        sequence: records.length - index,
        returned: !!record.undone || !!record.undonePaths?.includes(snapshot.path),
        title: record.title,
        at: record.at,
        key: record.id,
        record,
      }))
    if (snapshot.dirty && snapshot.saved)
      rows.push({ kind: 'saved', key: 'saved', at: snapshot.saved.modified, title: '当前已保存版' })
    return rows
  }, [snapshot])
  const [git, setGit] = useState(!!request.git && desktop)
  const [history, receive] = useState<GitFileHistory>()
  const [gitError, warn] = useState('')
  const [attempt, retry] = useState(0)
  const [localId, chooseBackup] = useState(request.checkpoint ?? '')
  const [gitId, chooseCommit] = useState('')
  const [picker, openPicker] = useState(false)
  useEffect(() => {
    if (!git || history) return
    let live = true
    warn('')
    const timer = setTimeout(() => {
      void workspace.gitFileHistory(snapshot.path, snapshot.lease).then(
        (result) => {
          if (live) receive(result)
        },
        (reason) => {
          if (live) warn(message(reason))
        },
      )
    }, 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [git, history, snapshot, workspace, attempt])
  const commits = useMemo<Item[]>(
    () =>
      history?.versions.map((record, index) => ({
        ...record,
        kind: 'git',
        id: history.id,
        index,
        key: 'git-' + index,
      })) ?? [],
    [history],
  )
  const items = git ? commits : local
  const item = items.find((row) => row.key === (git ? gitId : localId)) ?? items[0]
  function select(key: string) {
    if (git) chooseCommit(key)
    else chooseBackup(key)
    openPicker(false)
  }
  const ready = item && (
    <VersionList key={git ? 'git' : 'local'} items={items} current={item.key} select={select} />
  )
  return (
    <>
      <div className="lyc-time-modes" role="group" aria-label="文件历史来源">
        <button type="button" aria-pressed={!git} onClick={() => setGit(false)}>
          <History size={14} />
          本机记录 <small>{local.length}</small>
        </button>
        {desktop && (
          <button
            type="button"
            aria-pressed={git}
            title="只读查看本地 HEAD 上此路径的历史"
            onClick={() => setGit(true)}
          >
            <GitCommitHorizontal size={16} />
            Git 提交 {history && <small>{commits.length}</small>}
          </button>
        )}
        <span>
          {snapshot.current === null ? '文件已移除' : snapshot.dirty ? '对照草稿' : '对照当前文件'}
        </span>
      </div>
      {snapshot.conflict && (
        <p className="lyc-time-warning" role="alert">
          {snapshot.conflict}
        </p>
      )}
      {!git && snapshot.history.some((row) => row.pending) && (
        <p className="lyc-time-note">已略过尚待核对的写入记录。</p>
      )}
      {git && history && (
        <p className="lyc-time-note">
          仅查看本地 HEAD 的同一路径，未追踪改名前的记录。{history.truncated && '显示最近 100 个版本。'}
        </p>
      )}
      {item ? (
        <div className="lyc-time-layout">
          <aside>{ready}</aside>
          <section className="lyc-time-detail">
            <div className="lyc-time-summary">
              <span title={item.title}>
                <strong>{item.title}</strong>
                <small>
                  {time(item.at)}
                  {item.kind === 'git'
                    ? ' · ' + item.short
                    : item.kind === 'backup' && item.returned
                      ? ' · 已撤销'
                      : ''}
                </small>
              </span>
              <button
                type="button"
                className="lyc-button"
                aria-label="切换历史版本"
                onClick={() => openPicker(true)}
              >
                切换版本
                <ChevronDown size={13} />
              </button>
            </div>
            <SelectedVersion key={item.key} {...props} item={item} />
          </section>
        </div>
      ) : (
        <div className="lyc-time-empty">
          {git && !history && !gitError ? (
            <>
              <Spinner />
              <p role="status">正在读取本地 Git 提交…</p>
            </>
          ) : (
            <>
              <FileClock size={24} />
              <p role={gitError && git ? 'alert' : 'status'}>
                {git
                  ? gitError || '本地 HEAD 中没有该路径的文本版本。'
                  : '此文件暂无可恢复的本机记录。保存修改后可在这里查看。'}
              </p>
              {git && gitError && (
                <button type="button" className="text-btn" onClick={() => retry((value) => value + 1)}>
                  重试
                </button>
              )}
              {!git && desktop && (
                <button type="button" className="text-btn" onClick={() => setGit(true)}>
                  查看本地 Git 提交
                </button>
              )}
            </>
          )}
        </div>
      )}
      {picker && ready && (
        <Modal title="选择历史版本" close={() => openPicker(false)} extra="lyc-modal lyc-time-picker">
          {ready}
        </Modal>
      )}
    </>
  )
}

export function FileTimeline({ workspace, state, request, close, staged }: Props) {
  const [current, choose] = useState(request)
  const [picker, openPicker] = useState(false)
  const [generation, reload] = useState(0)
  const [snapshot, set] = useState<TimelineSnapshot>()
  const [error, warn] = useState('')
  const { path } = current
  const lease = state.project!.lease
  function refresh() {
    set(undefined)
    warn('')
    reload((id) => id + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void workspace.timelineSnapshot(path, lease, controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) set(data)
        },
        (reason) => {
          if (!controller.signal.aborted) warn(message(reason))
        },
      )
    }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [workspace, path, generation, lease])
  return (
    <Modal title="文件时间线" close={close} wide extra="lyc-modal lyc-timeline">
      <div className="lyc-time-file">
        <button type="button" title={path} aria-label="选择历史文件" onClick={() => openPicker(true)}>
          <FileClock size={16} />
          <span>{path}</span>
          <ChevronDown size={14} />
        </button>
        <IconButton icon={RefreshCw} size={15} label="刷新文件时间线" onClick={refresh} />
      </div>
      {error ? (
        <div role="alert" className="lyc-time-empty">
          <p>{error}</p>
          <button type="button" className="text-btn" onClick={refresh}>
            重新读取
          </button>
        </div>
      ) : snapshot?.path === path ? (
        <TimelineBody
          workspace={workspace}
          snapshot={snapshot}
          request={current}
          refresh={refresh}
          staged={staged}
        />
      ) : (
        <div role="status" className="lyc-time-empty">
          <Spinner />
          正在核对当前文件和草稿…
        </div>
      )}
      {picker && (
        <PathPicker
          state={state}
          path={path}
          close={() => openPicker(false)}
          select={(next) => {
            openPicker(false)
            if (next !== path) {
              choose({ path: next })
              refresh()
            }
          }}
        />
      )}
    </Modal>
  )
}
