import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight,
  BookOpenCheck,
  ChevronDown,
  Copy,
  Files,
  FolderOpen,
  LayoutTemplate,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { StudioKind, StudioSummary } from './contract'
import type { Recovery } from './recovery'
import { blankPaper, defaultNames, kindNames, type StudioContent } from './model'
import { fileAccept } from './ingest'
import { workbookFromText } from './sheets/delimited'
import { deckFromText } from './slides/outline'
import { Button, Dialog, Empty, icons, useStudio } from './shared'

const ReadingRoom = lazy(() => import('./reading'))
const TemplateBrowser = lazy(() =>
  import('./TemplateBrowser').then((m) => ({ default: m.TemplateBrowser })),
)
const kinds: StudioKind[] = ['document', 'sheet', 'slides', 'research', 'pdf']
const names: Record<StudioKind, string> = {
  document: '新建文档',
  sheet: '新建工作簿',
  slides: '新建演示',
  research: '文献库',
  pdf: '打开 PDF',
}
type Order = 'updated' | 'created' | 'title'
export type LibraryView = { query: string; order: Order; filter: StudioKind | 'all'; top: number }
const sortNames = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

function relativeDate(time: number): string {
  const date = new Date(time)
  const now = new Date()
  if (date.toDateString() === now.toDateString())
    return '今天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  return date.toLocaleDateString('zh-CN', {
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Stored previews still participate in search verbatim. Avoid repeating
 * an identical title in the limited width of the second line. */
function excerpt(item: StudioSummary) {
  let value = item.preview.trim()
  if (item.kind === 'document' && (value === item.title || value.startsWith(item.title + ' ')))
    value = value.slice(item.title.length).trim()
  if (item.kind === 'slides' && value.endsWith(' · ' + item.title))
    value = value.slice(0, -item.title.length - 3)
  return value.replace(/ ·\s*$/, '') || kindNames[item.kind]
}

export function LibraryHome({
  returnTo,
  items,
  backups,
  restore,
  loading,
  onImport,
  onOpen,
  onCopy,
  onDelete,
}: {
  returnTo: RefObject<LibraryView | undefined>
  items: StudioSummary[]
  backups: Recovery[]
  restore: (backup: Recovery) => void
  loading: boolean
  onImport: (file: File) => void
  onOpen: (id: string) => void
  onCopy: (id: string) => void
  onDelete: (id: string) => void
}) {
  const { start } = useStudio()
  const host = useRef<HTMLDivElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  // One return trip only. The parent is scoped to the active workspace.
  // No search terms, document names or scroll state go into storage.
  const [prior] = useState(() => returnTo.current)
  const [query, setQuery] = useState(prior?.query ?? '')
  const [order, sort] = useState<Order>(prior?.order ?? 'updated')
  const [filter, setFilter] = useState<StudioKind | 'all'>(prior?.filter ?? 'all')
  useLayoutEffect(() => {
    returnTo.current = undefined
    if (prior && host.current) host.current.scrollTop = prior.top
  }, [prior, returnTo])
  function resume(id: string) {
    returnTo.current = { query, order, filter, top: host.current?.scrollTop ?? 0 }
    onOpen(id)
  }
  const [browser, setBrowser] = useState(false)
  const [reading, openReading] = useState(false)
  const [deleting, setDeleting] = useState<StudioSummary>()
  const [dragging, setDragging] = useState(false)
  const matched = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    const rows = items.filter(
      (item) =>
        (filter === 'all' || item.kind === filter) &&
        (!term ||
          [item.title, item.preview, kindNames[item.kind]].some((s) =>
            s.toLocaleLowerCase().includes(term),
          )),
    )
    if (order === 'title') rows.sort((a, b) => sortNames.compare(a.title, b.title))
    else if (order === 'created') rows.sort((a, b) => b.createdAt - a.createdAt)
    return rows
  }, [items, filter, query, order])

  function browse(pdf = false) {
    if (!pick.current) return
    pick.current.accept = pdf ? '.pdf,application/pdf' : fileAccept
    pick.current.click()
  }
  function create(kind: StudioKind) {
    if (kind === 'pdf') return browse(true)
    if (kind === 'research') {
      const library = items.find((item) => item.kind === 'research')
      if (library) return resume(library.id)
    }
    const content: StudioContent =
      kind === 'document'
        ? blankPaper()
        : kind === 'sheet'
          ? workbookFromText('')
          : kind === 'slides'
            ? deckFromText('')
            : { kind: 'research', sources: [], style: 'gb' }
    start(defaultNames[kind], content)
  }
  function newLibrary() {
    const used = new Set(items.filter((item) => item.kind === 'research').map((item) => item.title))
    let name = defaultNames.research
    for (let n = 2; used.has(name); n++) name = defaultNames.research + ' ' + n
    start(name, { kind: 'research', style: 'gb', sources: [] })
  }
  const reset = () => {
    setQuery('')
    setFilter('all')
  }
  return (
    <div
      ref={host}
      className="lyx-home"
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files[0]) onImport(e.dataTransfer.files[0])
      }}
    >
      <input
        type="file"
        hidden
        aria-label="选择本机文件"
        accept={fileAccept}
        ref={pick}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onImport(file)
        }}
      />
      <section className="lyx-library">
        <header className="lyx-home-title">
          <h1>科研办公</h1>
          <div className="lyx-inline">
            <Button tone="outline" icon={LayoutTemplate} title="全部模板" onClick={() => setBrowser(true)}>
              模板
            </Button>
            <Button tone="primary" icon={FolderOpen} title="导入文件为本机副本" onClick={() => browse()}>
              打开文件
            </Button>
          </div>
        </header>
        {backups.map((backup) => (
          <div key={backup.ticket} className="lyx-recovery-row">
            <div>
              <strong>{backup.work.title || defaultNames[backup.work.kind]}</strong>
              <small>
                {relativeDate(backup.work.updatedAt)}
                {backup.temporary ? ' · 仅本次运行可恢复，请及时导出' : ' · 上次修改未写入原件'}
              </small>
            </div>
            <Button tone="outline" onClick={() => restore(backup)}>
              恢复草稿
            </Button>
          </div>
        ))}
        <nav className="lyx-create" aria-label="新建与打开">
          {kinds.map((kind) => {
            const Icon = icons[kind]
            return (
              <button
                type="button"
                key={kind}
                className={'lyx-kind-' + kind}
                disabled={kind === 'research' && loading}
                onClick={() => create(kind)}
              >
                <span>
                  <Icon strokeWidth={1.7} />
                </span>
                <strong>{names[kind]}</strong>
                {kind === 'pdf' || kind === 'research' ? <ArrowUpRight size={15} /> : <Plus size={15} />}
              </button>
            )
          })}
          <button type="button" className="lyx-kind-room" onClick={() => openReading(true)}>
            <span>
              <BookOpenCheck strokeWidth={1.7} />
            </span>
            <strong>多篇研读</strong>
            <ArrowUpRight size={15} />
          </button>
        </nav>
        <div className="lyx-line lyx-recent-head">
          <h2>
            我的作品
            {items.length > 0 && (
              <small aria-live="polite">
                {matched.length === items.length ? items.length : matched.length + ' / ' + items.length}
              </small>
            )}
          </h2>
          {items.length > 0 && (
            <div className="lyx-search">
              <Search size={15} />
              <input
                type="search"
                aria-label="搜索作品"
                value={query}
                placeholder="搜索名称或摘要"
                ref={search}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <Button
                  icon={X}
                  label="清除搜索"
                  onClick={() => {
                    setQuery('')
                    search.current?.focus()
                  }}
                />
              )}
            </div>
          )}
        </div>
        {items.length > 0 && (
          <div className="lyx-sort-row">
            <div className="lyx-filter" role="group" aria-label="按作品类型筛选">
              {(['all', ...kinds] as const).map((kind) => (
                <button
                  type="button"
                  key={kind}
                  aria-pressed={filter === kind}
                  aria-label={kind === 'all' ? '显示全部作品' : '筛选' + kindNames[kind]}
                  onClick={() => setFilter(kind)}
                >
                  {kind === 'all' ? '全部' : kindNames[kind]}
                </button>
              ))}
            </div>
            <label className="lyx-order">
              <select value={order} aria-label="作品排序" onChange={(e) => sort(e.target.value as Order)}>
                <option value="updated">最近修改</option>
                <option value="created">最近创建</option>
                <option value="title">按名称</option>
              </select>
              <ChevronDown size={13} aria-hidden />
            </label>
          </div>
        )}
        {filter === 'research' && items.some((item) => item.kind === 'research') && (
          <div className="lyx-new-library">
            <Button icon={Plus} tone="outline" onClick={newLibrary}>
              新建文献库
            </Button>
          </div>
        )}
        {matched.length ? (
          <ul className="lyx-files">
            {matched.map((item) => {
              const Icon = icons[item.kind]
              const timestamp = order === 'created' ? item.createdAt : item.updatedAt
              return (
                <li key={item.id} className={'lyx-kind-' + item.kind}>
                  <button className="lyx-file" type="button" onClick={() => resume(item.id)}>
                    <span>
                      <Icon size={20} strokeWidth={1.7} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>{excerpt(item)}</small>
                    </div>
                    <time
                      dateTime={new Date(timestamp).toISOString()}
                      title={
                        (order === 'created' ? '创建于 ' : '修改于 ') +
                        new Date(timestamp).toLocaleString('zh-CN')
                      }
                    >
                      {relativeDate(timestamp)}
                    </time>
                  </button>
                  <Button label={'复制 ' + item.title} icon={Copy} onClick={() => onCopy(item.id)} />
                  <Button label={'删除 ' + item.title} icon={Trash2} onClick={() => setDeleting(item)} />
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="lyx-library-empty">
            <Empty
              title={loading ? '正在读取作品' : items.length ? '没有匹配的作品' : '暂无作品'}
              icon={items.length ? Search : Files}
            >
              {!loading &&
                (items.length ? (
                  <Button tone="outline" onClick={reset}>
                    清除筛选
                  </Button>
                ) : (
                  <p>新建或打开的文件会保存在这里。</p>
                ))}
            </Empty>
          </div>
        )}
        <details className="lyx-library-foot">
          <summary>本机副本与支持格式</summary>
          <p>打开或拖入 DOCX、XLSX、PPTX、PDF、Markdown、文本、CSV、TSV、题录和灵元作品包。</p>
          <p>
            导入保留原件，副本在本机保存。Office
            文件会重新排版，部分插图和复杂格式可能变化，宏与动画不保留。
          </p>
        </details>
      </section>
      {browser && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在打开模板…
            </div>
          }
        >
          <TemplateBrowser close={() => setBrowser(false)} />
        </Suspense>
      )}
      {reading && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在打开研读工作区…
            </div>
          }
        >
          <ReadingRoom close={() => openReading(false)} />
        </Suspense>
      )}
      {dragging && <div className="lyx-drop">松开以导入文件</div>}
      {deleting && (
        <Dialog
          title="删除本机作品"
          onClose={() => setDeleting(undefined)}
          footer={
            <>
              <Button onClick={() => setDeleting(undefined)}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  onDelete(deleting.id)
                  setDeleting(undefined)
                }}
              >
                确认删除
              </Button>
            </>
          }
        >
          <p>将删除「{deleting.title}」及其本机笔记。此操作无法撤销，已导出的文件不受影响。</p>
        </Dialog>
      )}
    </div>
  )
}
