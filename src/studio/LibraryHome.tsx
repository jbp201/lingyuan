import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import {
  Archive,
  BookOpenCheck,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { StudioKind, StudioSummary } from './contract'
import type { Recovery } from './recovery'
import { blankPaper, defaultNames, kindNames } from './model'
import { fileAccept } from './ingest'
import { workbookFromText } from './sheets/delimited'
import { deckFromText } from './slides/outline'
import { Button, Dialog, Empty, icons, useStudio } from './shared'
import { TemplateBrowser } from './TemplateBrowser'
import { templates } from './templates'

const ReadingRoom = lazy(() => import('./reading'))

const kinds: StudioKind[] = ['document', 'sheet', 'slides', 'research', 'pdf']
const names: Record<StudioKind, string> = {
  document: '新建文档',
  sheet: '新建工作簿',
  slides: '新建演示',
  research: '文献库',
  pdf: '打开 PDF',
}
const coverKeys = ['article', 'meeting', 'budget', 'notice', 'defense', 'review', 'monthly']

function Cover({ index }: { index: number }) {
  return (
    <div className={'lyx-cover lyx-cover-' + coverKeys[index]} aria-hidden>
      <div className="lyx-mini-page">
        {index === 0 && (
          <>
            <b>研究进展</b>
            <i />
            <em />
            <i />
            <i />
            <i />
            <i />
            <em />
            <i />
            <i />
          </>
        )}
        {index === 1 && (
          <>
            <b>会议纪要</b>
            <i />
            <i />
            <div className="lyx-checks">
              {[0, 1, 2].map((n) => (
                <div key={n}>
                  <Check size={10} />
                  <i />
                </div>
              ))}
            </div>
          </>
        )}
        {index === 2 && (
          <>
            <b>预算执行</b>
            <div className="lyx-mini-bars">
              {[54, 86, 43, 68, 91, 49].map((h, n) => (
                <i key={n} style={{ height: h + '%' }} />
              ))}
            </div>
            <i />
            <i />
          </>
        )}
        {index === 3 && (
          <>
            <div className="lyx-label-tag">{'{{姓名}}'}</div>
            <i />
            <i />
            <i />
            <i />
            <i />
          </>
        )}
        {index === 4 && (
          <>
            <b>研究答辩</b>
            <i />
            <em />
          </>
        )}
        {index === 5 && (
          <>
            <BookOpenText size={17} />
            <b>文献综述</b>
            <i />
            <i />
            <em />
            <i />
            <i />
          </>
        )}
        {index === 6 && (
          <>
            <b>单位月报</b>
            <div className="lyx-mini-bars">
              {[62, 58, 73, 76, 86, 84].map((height, n) => (
                <i key={n} style={{ height: height + '%' }} />
              ))}
            </div>
            <i />
            <em />
          </>
        )}
      </div>
    </div>
  )
}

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

export function LibraryHome({
  items,
  backups,
  restore,
  loading,
  onImport,
  onOpen,
  onCopy,
  onDelete,
}: {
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
  const pick = useRef<HTMLInputElement>(null)
  const shelf = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StudioKind | 'all'>('all')
  const [browser, setBrowser] = useState(false)
  const [reading, openReading] = useState(false)
  const [deleting, setDeleting] = useState<StudioSummary>()
  const [dragging, setDragging] = useState(false)
  const matched = useMemo(() => {
    const term = query.trim().toLowerCase()
    return items.filter(
      (item) =>
        (filter === 'all' || item.kind === filter) &&
        (!term || (item.title + '\n' + item.preview).toLowerCase().includes(term)),
    )
  }, [items, filter, query])

  function create(kind: StudioKind) {
    if (kind === 'pdf') {
      if (pick.current) {
        pick.current.accept = '.pdf'
        pick.current.click()
      }
      return
    }
    if (kind === 'research') {
      const library = items.find((item) => item.kind === 'research')
      if (library) {
        onOpen(library.id)
        return
      }
    }
    const content =
      kind === 'document'
        ? blankPaper()
        : kind === 'sheet'
          ? workbookFromText('')
          : kind === 'slides'
            ? deckFromText('')
            : templates[5].create()
    start(defaultNames[kind], content)
  }

  return (
    <div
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
          <div>
            <h1>文稿与研究</h1>
            <p>在本机写作、整理数据与管理文献</p>
          </div>
          <Button
            tone="primary"
            icon={Upload}
            onClick={() => {
              if (pick.current) {
                pick.current.accept = fileAccept
                pick.current.click()
              }
            }}
          >
            导入文件
          </Button>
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
        <div className="lyx-create">
          {kinds.map((kind) => {
            const Icon = icons[kind]
            return (
              <button type="button" key={kind} className={'lyx-kind-' + kind} onClick={() => create(kind)}>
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
        </div>
        <div className="lyx-line lyx-shelf-heading">
          <h2>从模板开始</h2>
          <div className="lyx-inline">
            <Button onClick={() => setBrowser(true)}>全部模板</Button>
            <Button
              icon={ChevronLeft}
              label="上一组模板"
              onClick={() => shelf.current?.scrollBy({ left: -350, behavior: 'smooth' })}
            />
            <Button
              icon={ChevronRight}
              label="下一组模板"
              onClick={() => shelf.current?.scrollBy({ left: 350, behavior: 'smooth' })}
            />
          </div>
        </div>
        <div className="lyx-shelf" ref={shelf}>
          {templates.map((template, i) => (
            <button
              key={template.id}
              type="button"
              className={'lyx-template lyx-kind-' + template.kind}
              onClick={() => start(template.title, template.create())}
            >
              <Cover index={i} />
              <strong>{template.title}</strong>
              <small>{template.hint}</small>
            </button>
          ))}
        </div>
        <div className="lyx-line lyx-recent-head">
          <h2>我的作品</h2>
          <label className="lyx-search">
            <Search size={15} />
            <input
              type="search"
              value={query}
              placeholder="搜索作品"
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && <Button icon={X} label="清除搜索" onClick={() => setQuery('')} />}
          </label>
        </div>
        <div className="lyx-filter">
          {(['all', ...kinds] as const).map((kind) => (
            <button type="button" key={kind} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
              {kind === 'all' ? '全部' : kindNames[kind]}
            </button>
          ))}
        </div>
        {matched.length ? (
          <ul className="lyx-files">
            {matched.map((item) => {
              const Icon = icons[item.kind]
              return (
                <li key={item.id} className={'lyx-kind-' + item.kind}>
                  <button className="lyx-file" type="button" onClick={() => onOpen(item.id)}>
                    <span>
                      <Icon size={20} strokeWidth={1.7} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.preview || kindNames[item.kind]}</small>
                    </div>
                    <time dateTime={new Date(item.updatedAt).toISOString()}>
                      {relativeDate(item.updatedAt)}
                    </time>
                  </button>
                  <Button label={'复制 ' + item.title} icon={Copy} onClick={() => onCopy(item.id)} />
                  <Button label={'删除 ' + item.title} icon={Trash2} onClick={() => setDeleting(item)} />
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty
            title={loading ? '正在读取作品' : !items.length ? '还没有作品' : '没有找到匹配的作品'}
            icon={items.length ? Search : Archive}
          >
            <p>
              {items.length
                ? '试试其他名称或类型。'
                : '可从模板开始，或导入 DOCX、XLSX、PPTX、PDF、Markdown、文本、表格和题录。'}
            </p>
            {!loading && !items.length && (
              <Button
                tone="outline"
                icon={FolderOpen}
                onClick={() => {
                  if (pick.current) {
                    pick.current.accept = fileAccept
                    pick.current.click()
                  }
                }}
              >
                选择本机文件
              </Button>
            )}
          </Empty>
        )}
        <p className="lyx-library-foot">
          这里保存的是本机副本。Office
          导入会重排内容，可保留常用插图或每页主要配图。复杂格式、宏和动画不保留，请保管原件。
        </p>
      </section>
      {browser && <TemplateBrowser close={() => setBrowser(false)} />}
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
