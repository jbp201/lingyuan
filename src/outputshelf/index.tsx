import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Layers3,
  MessageSquare,
  Presentation,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { openStudio, openThread, scope, threadById, ui, useData, useStoreStatus, useUI } from '../core/app'
import { WorkActions } from '../delivery/FileActions'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import {
  outputIndex,
  dateLabel,
  filterOutputs,
  fullTime,
  matchingPath,
  shortTime,
  type Output,
} from './model'
import { useLibrary } from './useLibrary'
import { available, maxOutputs, selectable } from './batch/naming'
import './batch/batch.css'
import './shelf.css'

const Files = lazy(() => import('./Files'))
const PackageReview = lazy(() => import('./batch/Review'))
const BATCH = 40

export type OutputShelfProps = { close: () => void; threadId?: string }

function fileIcon(row: Output) {
  if (row.type === 'files') return row.paths.length > 1 ? FileArchive : FileCode2
  switch (row.work.kind) {
    case 'sheet':
      return FileSpreadsheet
    case 'slides':
      return Presentation
    case 'research':
      return BookOpen
    default:
      return FileText
  }
}

function stillHere(row: Output) {
  const source = threadById(row.thread.id)
  if (!source || source.origin) return false
  const message = source.entries.find((entry) => entry.id === row.entryId && entry.role === 'assistant')
  return row.type === 'work'
    ? message?.artifacts?.some((item) => item.id === row.work.id && item.kind === row.work.kind)
    : message?.outputs?.some((item) => item.id === row.set.id)
}

// The application's normal toast is behind a modal dialog. Mirror new feedback here.
function ResultStatus({ busy, count }: { busy: boolean; count: number }) {
  const notice = useUI((s) => s.notice)
  const initial = useRef(notice?.id)
  const feedback = notice && notice.id !== initial.current ? notice : undefined
  return (
    <div className="lyos-count" role="status" data-tone={feedback?.type}>
      {feedback ? (
        feedback.text
      ) : busy ? (
        <>
          <Spinner />
          核对本机作品
        </>
      ) : (
        <>{count} 项 · 按生成时间排序</>
      )}
    </div>
  )
}

function FileRow({
  row,
  expanded,
  toggle,
  open,
  source,
  opening,
  error,
  member,
  selected,
  onPick,
}: {
  row: Output
  expanded: boolean
  toggle: () => void
  open: () => void
  source: () => void
  opening: boolean
  error?: string
  member?: string
  selected?: boolean
  onPick?: () => void
}) {
  const id = useId()
  const block = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => {
    const entry = block.current
    const scroller = entry?.closest<HTMLElement>('.lyos-results')
    if (!entry || !scroller || !expanded) return
    // A lazy archive can finish loading after the tap. Reveal the controls once, then
    // leave scrolling to the user, including while they browse the archive contents.
    const observer = new ResizeObserver(() => {
      if (entry.querySelector('.lyos-loading')) return
      const area = scroller.getBoundingClientRect()
      const box = entry.getBoundingClientRect()
      const top = box.top - area.top - 38
      if (top < 0 || box.bottom > area.bottom) scroller.scrollTop += top
      observer.disconnect()
    })
    observer.observe(entry)
    return () => observer.disconnect()
  }, [expanded])
  const Icon = fileIcon(row)
  const work = row.type === 'work'
  const unavailable = work && row.state !== 'ready'
  const thread = row.thread.title || '未命名对话'
  const title = work ? row.work.title : row.set.title
  const count = row.type === 'files' && row.paths.length > 1 ? row.paths.length : 0
  const label = work ? '打开 ' : '查看和另存 '
  const tooltip = title && title !== row.name ? title + '\n' + row.name : row.name
  return (
    <li
      className="lyos-row"
      ref={block}
      data-open={expanded}
      data-picking={!!onPick}
      data-picked={!!selected}
    >
      <div className="lyos-summary">
        {onPick && (
          <input
            type="checkbox"
            className="ly-pack-check"
            checked={!!selected}
            disabled={unavailable}
            onChange={onPick}
            aria-label={'选择 ' + row.name}
          />
        )}
        <button
          className="lyos-file"
          type="button"
          title={tooltip}
          disabled={unavailable || opening}
          aria-label={(onPick ? '切换选择 ' : label) + row.name}
          aria-expanded={!work ? expanded : undefined}
          aria-controls={!work ? id : undefined}
          onClick={onPick ?? (work ? open : toggle)}
        >
          <Icon size={20} strokeWidth={1.7} aria-hidden />
          <span>
            <strong>{row.name}</strong>
            <span className="lyos-meta">
              <b>{row.format.toUpperCase()}</b>
              {count > 1 && <span>{count} 个文件</span>}
              {row.at > 0 && (
                <time dateTime={new Date(row.at).toISOString()} title={fullTime(row.at)}>
                  {shortTime(row.at)}
                </time>
              )}
              {row.thread.archived && <span>已归档</span>}
              {row.thread.private && <span>仅本机</span>}
              {work && row.state === 'missing' && <span className="lyos-missing">本机未找到</span>}
            </span>
          </span>
          {work && !unavailable && !onPick && (
            <span className="lyos-open">{opening ? <Spinner /> : '打开'}</span>
          )}
        </button>
        {!unavailable && !onPick && (
          <button
            className="lyos-action"
            type="button"
            aria-controls={id}
            aria-expanded={expanded}
            aria-label={(expanded ? '收起文件操作 ' : '展开文件操作 ') + row.name}
            title={expanded ? '收起文件操作' : '查看文件与另存选项'}
            onClick={toggle}
          >
            <ArrowDownToLine size={15} aria-hidden />
            {work ? '另存' : '查看与另存'}
            <ChevronDown size={14} aria-hidden />
          </button>
        )}
      </div>
      {member && (
        <div className="lyos-member" title={member}>
          包含 <bdi>{member}</bdi>
        </div>
      )}
      <div className="lyos-source">
        <button
          type="button"
          className="lyos-origin"
          title={'回到原消息 · ' + thread}
          aria-label={'回到原消息 · ' + thread}
          disabled={!!onPick}
          onClick={source}
        >
          <MessageSquare size={14} aria-hidden />
          <span>{thread}</span>
          <ArrowUpRight size={14} aria-hidden />
        </button>
        {row.project && (
          <span title={'项目空间 · ' + row.project}>
            <Layers3 size={14} aria-hidden />
            <span>空间 · {row.project}</span>
          </span>
        )}
        {row.folder && (
          <span title={'项目文件夹 · ' + row.folder}>
            <Folder size={14} aria-hidden />
            <span>文件夹 · {row.folder}</span>
          </span>
        )}
      </div>
      {error && (
        <p className="lyos-problem" role="alert">
          {error}
        </p>
      )}
      <div id={id} hidden={!expanded} className="lyos-detail">
        {expanded &&
          !unavailable &&
          (row.type === 'work' ? (
            <div className="lyos-work-actions">
              <WorkActions item={row.work} thread={row.thread} />
            </div>
          ) : (
            <Suspense
              fallback={
                <p className="lyos-loading" role="status">
                  <Spinner />
                  读取文件
                </p>
              }
            >
              <Files set={row.set} thread={row.thread} />
            </Suspense>
          ))}
      </div>
    </li>
  )
}

export default function OutputShelf({ close, threadId }: OutputShelfProps) {
  const owner = useRef(scope()).current
  const initial = useRef({ page: ui().page, thread: ui().thread })
  const page = useUI((s) => s.page)
  const activeThread = useUI((s) => s.thread)
  const valid = useStoreStatus((s) => s.ready && s.scope === owner)
  const threads = useData((s) => s.threads)
  const projects = useData((s) => s.projects)
  const local = threadId ? threads.find((t) => t.id === threadId && !t.origin) : undefined
  const [current, select] = useState(!!local)
  const [query, search] = useState('')
  const [format, filter] = useState('')
  const [limit, more] = useState(BATCH)
  const [picks, choose] = useState<Map<string, Output>>()
  const [checking, review] = useState(false)
  const [limitHint, hint] = useState('')
  const [expanded, show] = useState<string>()
  const [reading, read] = useState<string>()
  const [error, fail] = useState<{ key: string; text: string }>()
  const alive = useRef(true)
  const request = useRef(0)
  const onClose = useRef(close)
  onClose.current = close
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const useCurrent = current && !!local
  const requiresWorks = useMemo(
    () =>
      valid &&
      threads.some(
        (thread) =>
          !thread.origin &&
          thread.entries.some((message) => message.role === 'assistant' && message.artifacts?.length),
      ),
    [valid, threads],
  )
  const library = useLibrary(owner, requiresWorks)
  const index = useMemo(() => outputIndex(projects, library.items), [projects, library.items])
  const all = useMemo(() => (valid ? index(threads) : []), [valid, threads, index])
  const here = useMemo(() => (local ? all.filter((row) => row.thread.id === local.id) : []), [all, local])
  const choices = useCurrent ? here : all
  const formats = useMemo(() => [...new Set(choices.flatMap((r) => r.formats))].sort(), [choices])
  const kind = formats.includes(format) ? format : ''
  const rows = useMemo(() => filterOutputs(choices, query, kind), [choices, query, kind])
  const visible = rows.slice(0, limit)
  const quit = () => {
    if (!alive.current) return
    alive.current = false
    request.current++
    onClose.current()
  }
  useEffect(() => {
    alive.current = true
    window.addEventListener('lingyuan:scope-leave', quit)
    return () => {
      alive.current = false
      request.current++
      window.removeEventListener('lingyuan:scope-leave', quit)
    }
  }, [])
  useEffect(() => {
    if (!valid || initial.current.page !== page || initial.current.thread !== activeThread) quit()
  }, [valid, page, activeThread])
  useEffect(() => {
    list.current?.scrollTo({ top: 0 })
    more(BATCH)
    show(undefined)
    fail(undefined)
    request.current++
    read(undefined)
  }, [query, kind, useCurrent])
  if (!valid) return null
  const someMissing =
    !!picks &&
    [...picks.values()].some(
      (o) =>
        !all.some(
          (v) =>
            v.key === o.key &&
            available(v) &&
            (o.type === 'files' || (v.type === 'work' && v.modified === o.modified)),
        ),
    )
  const eligible = visible.filter(available)
  const allShown = !!eligible.length && eligible.every((r) => picks?.has(selectable(r)))
  const selectFiles = (files: Output[], include: boolean) => {
    const next = new Map(picks)
    for (const row of files) {
      const k = selectable(row)
      if (include) next.set(k, row)
      else next.delete(k)
    }
    if (next.size > maxOutputs) {
      hint('一次最多选 ' + maxOutputs + ' 项，请缩小筛选或逐项选择。')
      return
    }
    hint('')
    choose(next)
  }

  function source(row: Output) {
    if (!alive.current || scope() !== owner) return
    if (!stillHere(row)) {
      fail({ key: row.key, text: '原消息已移除。请刷新列表。' })
      return
    }
    quit()
    openThread(row.thread.id, row.entryId)
  }
  async function open(row: Output) {
    if (row.type !== 'work' || row.state !== 'ready' || !alive.current || scope() !== owner) return
    const attempt = ++request.current
    const allowed = () => alive.current && attempt === request.current && owner === scope()
    read(row.key)
    fail(undefined)
    try {
      const { loadWork } = await import('../studio/library')
      if (!allowed()) return
      const item = await loadWork(row.work.id, owner)
      if (!allowed()) return
      if (!stillHere(row) || item.kind !== row.work.kind || item.id !== row.work.id)
        throw Error('原作品已改变。')
      quit()
      openStudio({ kind: item.kind, itemId: item.id })
    } catch (e) {
      if (allowed()) {
        const missing = e instanceof Error && /没有找到|已删除/.test(e.message)
        fail({
          key: row.key,
          text: missing
            ? '原文件已不在本机，可回到原消息查看当时的回复。'
            : '这份作品暂时无法打开。请刷新，或回到原消息核对。',
        })
        library.refresh()
      }
    } finally {
      if (allowed()) read(undefined)
    }
  }
  const reset = () => {
    search('')
    filter('')
    input.current?.focus()
  }
  const content: ReactNode[] = []
  const now = new Date()
  for (let from = 0; from < visible.length;) {
    const label = dateLabel(visible[from].at, now)
    let to = from + 1
    while (to < visible.length && dateLabel(visible[to].at, now) === label) to++
    content.push(
      <section className="lyos-group" key={label} aria-label={label}>
        <h3>{label}</h3>
        <ul>
          {visible.slice(from, to).map((row) => (
            <FileRow
              key={row.key}
              row={row}
              selected={picks?.has(selectable(row))}
              onPick={picks ? () => selectFiles([row], !picks.has(selectable(row))) : undefined}
              opening={reading === row.key}
              expanded={expanded === row.key}
              toggle={() => show(expanded === row.key ? undefined : row.key)}
              source={() => source(row)}
              open={() => void open(row)}
              error={error?.key === row.key ? error.text : undefined}
              member={matchingPath(row, query, kind)}
            />
          ))}
        </ul>
      </section>,
    )
    from = to
  }
  return (
    <Modal
      title="对话文件"
      close={() => {
        // React also bubbles a nested preview's cancel event to its containing dialog.
        if (!list.current?.querySelector('dialog[open]')) quit()
      }}
      extra="lyos-panel"
    >
      <div className="lyos-filters">
        <div className="lyos-top">
          <div className="lyos-toggle" role="group" aria-label="会话范围">
            {local && (
              <button
                type="button"
                aria-pressed={useCurrent}
                title={local.title}
                onClick={() => {
                  select(true)
                  filter('')
                }}
              >
                当前会话 <span>{here.length}</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={!useCurrent}
              onClick={() => {
                select(false)
                filter('')
              }}
            >
              全部会话 <span>{all.length}</span>
            </button>
          </div>
          <div className="ly-pack-toggles">
            {!!all.length && (
              <button
                className="text-btn ly-pack-toggle"
                aria-pressed={!!picks}
                disabled={!!reading}
                onClick={() => {
                  show(undefined)
                  choose(picks ? undefined : new Map())
                  hint('')
                }}
              >
                <FileArchive size={16} />
                {picks ? '取消' : '打包'}
              </button>
            )}
            {!picks && (
              <IconButton
                label="刷新文件列表"
                icon={RefreshCw}
                disabled={library.busy}
                onClick={() => {
                  fail(undefined)
                  library.refresh()
                }}
              />
            )}
          </div>
        </div>
        <div className="lyos-query">
          <label>
            <Search size={17} aria-hidden />
            <input
              ref={input}
              type="search"
              placeholder="文件名、格式或会话"
              aria-label="搜索对话文件"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => {
                  search('')
                  input.current?.focus()
                }}
              >
                <X size={16} />
              </button>
            )}
          </label>
          <select value={kind} aria-label="按文件格式筛选" onChange={(e) => filter(e.target.value)}>
            <option value="">全部格式</option>
            {formats.map((format) => (
              <option value={format} key={format}>
                {format.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        {requiresWorks && library.error && (
          <p className="lyos-problem" role="alert">
            {library.error}
            <button type="button" onClick={library.refresh}>
              重试
            </button>
          </p>
        )}
        {!picks ? (
          <ResultStatus busy={library.busy} count={rows.length} />
        ) : (
          <>
            <div className="ly-pack-options-line">
              <button
                className="text-btn"
                disabled={!eligible.length}
                onClick={() => selectFiles(eligible, !allShown)}
              >
                {allShown ? '取消已显示' : '全选已显示'} · {eligible.length}
              </button>
              <button
                className="text-btn"
                disabled={!picks.size}
                onClick={() => {
                  choose(new Map())
                  hint('')
                }}
              >
                清空
              </button>
              <button
                className="btn primary sm"
                disabled={!picks.size || someMissing}
                onClick={() => review(true)}
              >
                核对交付 · {picks.size}
              </button>
            </div>
            {(someMissing || limitHint) && (
              <p role="alert" className="lyos-problem">
                {someMissing ? '所选作品已变化或移除，请清空后重选。' : limitHint}
              </p>
            )}
          </>
        )}
      </div>
      <div className="lyos-results" ref={list} tabIndex={0} aria-label="文件列表">
        {checking && picks && (
          <Suspense fallback={<Spinner />}>
            <PackageReview
              owner={owner}
              outputs={[...picks.values()]}
              close={() => review(false)}
              finish={() => {
                review(false)
                choose(undefined)
                hint('')
              }}
            />
          </Suspense>
        )}
        {content}
        {limit < rows.length && (
          <button type="button" className="lyos-more" onClick={() => more(limit + BATCH)}>
            加载更多 · 还有 {rows.length - limit} 项
          </button>
        )}
        {!rows.length && !library.busy && (
          <div className="lyos-empty">
            <FileText size={24} strokeWidth={1.6} aria-hidden />
            <strong>
              {choices.length ? '没有匹配的文件' : useCurrent ? '当前会话还没有文件' : '还没有对话文件'}
            </strong>
            {choices.length ? (
              <button type="button" onClick={reset}>
                清除筛选
              </button>
            ) : useCurrent && all.length ? (
              <button
                type="button"
                onClick={() => {
                  select(false)
                  reset()
                }}
              >
                查看全部会话
              </button>
            ) : (
              <p>在本机对话中生成的文档、表格、演示和源文件会显示在这里。</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
