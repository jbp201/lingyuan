import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookMarked,
  BookPlus,
  Highlighter,
  Scan,
  ScanText,
  Copy,
  FilePlus2,
  LoaderCircle,
  Minus,
  NotebookPen,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Square,
} from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  Assistant,
  Button,
  Dialog,
  Empty,
  Tabs,
  useCopy,
  useStudio,
  Toolstrip,
  type EditorProps,
} from '../shared'
import { loadAttachment } from '../library'
import { blankPaper, errorText, type PdfNotes, type PdfMark, type PageRect, type Figure } from '../model'
import { openPdf, pageText, rasterPage } from './pdf'
import { budget, regionImage } from '../media'
import { turnRect } from './notebook'
import { AnnotationLayer, ClipToLibrary, draftMark, HighlightedText, MarkEditor } from './Annotations'
import './reader.css'

type Mode = 'page' | 'text' | 'notes'
type Tool = 'find' | 'bookmarks' | 'assistant' | 'library'

export default function PdfReader({ value, id, title, change }: EditorProps<PdfNotes>) {
  const { scope, start, notify, run, recognizeText } = useStudio()
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [problem, setProblem] = useState('')
  const [unlock, setUnlock] = useState<{ submit: (p: string) => void; retry: boolean }>()
  const [mode, setMode] = useState<Mode>('page')
  const [tool, setTool] = useState<Tool>()
  const [zoom, setZoom] = useState(1)
  const [turn, setTurn] = useState(0)
  const [pageInput, setInput] = useState('')
  const [pageContent, setPageContent] = useState<{ n: number; text: string }>()
  const [mark, setMark] = useState<PdfMark>()
  const [drawing, setDrawing] = useState(false)
  const textNode = useRef<HTMLParagraphElement>(null)
  const selection = useRef('')
  const password = useRef<HTMLInputElement>(null)
  const page = Math.max(1, Math.min(value.page, doc?.numPages ?? value.page))
  const marked = value.bookmarks.includes(page)
  const recognized = value.ocr?.[page]
  const content = recognized || (pageContent?.n === page ? pageContent.text : '')
  const note = value.notes[page] ?? ''
  const marks = value.marks || []
  const onPage = marks.filter((m) => m.page === page)
  const updateMark = (next?: PdfMark) => {
    if (!mark) return
    const filtered = marks.filter((entry) => entry.id !== mark.id)
    change({ ...value, marks: next ? [...filtered, next] : filtered })
    setMark(undefined)
  }
  useEffect(() => {
    selection.current = ''
    if (mode === 'page') return
    const selected = () => {
      const range = window.getSelection()
      if (!range || !range.rangeCount || !textNode.current) return
      const current = range.getRangeAt(0)
      if (textNode.current.contains(current.commonAncestorContainer)) {
        selection.current = range.toString().trim()
      }
    }
    document.addEventListener('selectionchange', selected)
    return () => document.removeEventListener('selectionchange', selected)
  }, [mode, page])
  const copy = useCopy()
  const close = () => setTool(undefined)
  const go = (n: number) => {
    setInput('')
    if (doc && n >= 1 && n <= doc.numPages && Number.isInteger(n)) change({ ...value, page: n }, 'go')
    else notify('请输入范围内的页码。', true)
  }
  const recognize = () => {
    if (!recognizeText || !doc) return
    run('正在本机识别第 ' + page + ' 页', async () => {
      const result = (await recognizeText(await rasterPage(doc, page))).trim()
      if (!result) throw new Error('未能识别本页文字，请检查图像清晰度。')
      change({ ...value, ocr: { ...value.ocr, [page]: result } })
      setMode('text')
    })
  }
  const annotate = (text: string) =>
    change({ ...value, notes: { ...value.notes, [page]: text } }, 'note:' + page)

  useEffect(() => {
    let stop = false
    let task: ReturnType<typeof openPdf> | undefined
    void loadAttachment(id, scope)
      .then(async (bytes) => {
        if (stop) return
        task = openPdf(bytes)
        task.onPassword = (submit: (p: string) => void, reason: number) => {
          if (!stop) setUnlock({ submit, retry: reason === 2 })
        }
        const document = await task.promise
        if (!stop) setDoc(document)
      })
      .catch((e) => {
        if (!stop) setProblem(errorText(e))
      })
    return () => {
      stop = true
      void task?.destroy().catch(() => undefined)
    }
  }, [id, scope])

  useEffect(() => {
    let disposed = false
    if (doc)
      void pageText(doc, page)
        .then((text) => {
          if (!disposed) setPageContent({ n: page, text })
        })
        .catch(() => {
          if (!disposed) setPageContent({ n: page, text: '' })
        })
    return () => {
      disposed = true
    }
  }, [doc, page])

  if (unlock)
    return (
      <Empty title={unlock.retry ? '密码不正确，请重新输入' : '此 PDF 需要打开密码'}>
        <form
          className="lyx-inline"
          onSubmit={(e) => {
            e.preventDefault()
            const input = password.current
            if (!input) return
            const pass = input.value
            input.value = ''
            setUnlock(undefined)
            unlock.submit(pass)
          }}
        >
          <input ref={password} type="password" autoComplete="off" aria-label="PDF 打开密码" />
          <Button type="submit" tone="primary">
            打开
          </Button>
        </form>
        <p>只在本机用于本次阅读，不会存入作品库。</p>
      </Empty>
    )
  if (problem || !doc)
    return (
      <Empty title={problem ? '无法打开 PDF' : '正在加载 PDF'}>
        <p>{problem}</p>
      </Empty>
    )

  return (
    <div className="lyx-surface">
      <Toolstrip>
        <Tabs<Mode>
          value={mode}
          onChange={setMode}
          label="PDF 阅读模式"
          options={[
            ['page', '原文'],
            ['text', '文字'],
            ['notes', '笔记'],
          ]}
        />
        {mode === 'page' ? (
          <Button icon={Scan} aria-pressed={drawing} onClick={() => setDrawing(!drawing)}>
            {drawing ? '取消框选' : '框选批注'}
          </Button>
        ) : (
          <Button
            icon={Highlighter}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMark(draftMark(page, selection.current))}
          >
            摘录
          </Button>
        )}
        {recognizeText && (
          <Button icon={ScanText} onClick={recognize}>
            本页识字
          </Button>
        )}
        <Button label="全文检索" icon={Search} onClick={() => setTool('find')} />
        <Button
          label={marked ? '移除本页书签' : '收藏本页'}
          aria-pressed={marked}
          icon={Bookmark}
          onClick={() =>
            change({
              ...value,
              bookmarks: marked
                ? value.bookmarks.filter((n) => n !== page)
                : [...value.bookmarks, page].sort((a, b) => a - b),
            })
          }
        />
        <Button icon={BookMarked} label="书签与笔记" onClick={() => setTool('bookmarks')}>
          {value.bookmarks.length || ''}
        </Button>
        {mode === 'page' && (
          <>
            <span className="lyx-vert" />
            <Button icon={Minus} label="缩小" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)} />
            <Button label="适应宽度" onClick={() => setZoom(1)}>
              {Math.round(zoom * 100)}%
            </Button>
            <Button icon={Plus} label="放大" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)} />
            <Button icon={RotateCw} label="顺时针旋转" onClick={() => setTurn((turn + 90) % 360)} />
          </>
        )}
        <Button icon={BookPlus} label="关联到文献库" onClick={() => setTool('library')}>
          文献笔记
        </Button>
        <Button icon={Copy} label="复制本页文字" disabled={!content} onClick={() => void copy(content)} />
        <Button
          icon={FilePlus2}
          label="将本页转换为文档"
          disabled={!content}
          onClick={() => {
            start(
              title + ' · 第 ' + page + ' 页',
              blankPaper(
                '# ' +
                  title +
                  ' · 第 ' +
                  page +
                  ' 页\n\n' +
                  content +
                  (note ? '\n\n## 阅读笔记\n\n' + note : ''),
              ),
            )
          }}
        />
        <Button
          icon={Sparkles}
          tone="soft"
          className="lyx-tool-push"
          onClick={() => setTool('assistant')}
          disabled={!content}
        >
          本页精读
        </Button>
      </Toolstrip>
      {mode === 'page' && drawing && (
        <div className="lyx-draw-guide">在页面上拖动，框选要标记的段落、表格或插图。</div>
      )}
      {mode === 'page' ? (
        <PagePanel
          doc={doc}
          page={page}
          zoom={zoom}
          turn={turn}
          marks={onPage}
          drawing={drawing}
          onEdit={setMark}
          onDraw={(rect, crop) => {
            setDrawing(false)
            const next = draftMark(page, '', rect)
            try {
              if (crop) {
                budget(
                  marks.map((m) => m.crop),
                  crop,
                )
                next.crop = crop
              }
            } catch {
              notify('批注截图已达到容量上限，仍将保留框选位置和文字。', true)
            }
            setMark(next)
          }}
        />
      ) : (
        <div className="lyx-pdf-text">
          <section key={page}>
            <small>
              {title} · 第 {page} 页
            </small>
            {mode === 'notes' && (
              <label className="lyx-field">
                本页笔记
                <textarea
                  value={note}
                  rows={7}
                  placeholder="记录关键表述、页码和后续问题…"
                  onChange={(e) => annotate(e.target.value)}
                />
              </label>
            )}
            {mode === 'notes' && !!onPage.length && (
              <div className="lyx-mark-list">
                {onPage.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={'lyx-color-' + m.color}
                    onClick={() => setMark(m)}
                  >
                    <small>{m.rect ? '框选标记' : '文字摘录'}</small>
                    {m.crop && <img className="lyx-mark-image" src={m.crop.data} alt="PDF 框选区域" />}
                    <span>{m.quote}</span>
                    <strong>{m.comment}</strong>
                  </button>
                ))}
              </div>
            )}
            {recognized && (
              <div className="lyx-line lyx-notice">
                <span>当前为本机识别文字，请对照原文校正。</span>
                <Button
                  onClick={() => {
                    const ocr = { ...value.ocr }
                    delete ocr[page]
                    change({ ...value, ocr })
                  }}
                >
                  移除识别
                </Button>
              </div>
            )}
            {mode === 'text' && <small>　选择一段文字，再点“摘录”添加高亮和批注。</small>}
            {content ? (
              <p ref={textNode}>
                <HighlightedText text={content} marks={onPage} edit={setMark} />
              </p>
            ) : (
              <Empty title={pageContent?.n === page ? '本页没有可提取的文本' : '正在提取本页文字'}>
                {recognizeText ? (
                  <Button icon={ScanText} tone="soft" onClick={recognize}>
                    在本机识别此页
                  </Button>
                ) : (
                  <p>此设备暂未启用识字。可以在原文中框选区域或手工记笔记。</p>
                )}
              </Empty>
            )}
          </section>
        </div>
      )}
      <div className="lyx-pdf-foot">
        <Button label="上一页" icon={ArrowLeft} disabled={page <= 1} onClick={() => go(page - 1)} />
        <input
          inputMode="numeric"
          value={pageInput || page}
          aria-label="跳转页码"
          onFocus={(e) => e.target.select()}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') go(Number(pageInput || page))
          }}
        />
        <button onClick={() => go(Number(pageInput || page))}>/ {doc.numPages} 页</button>
        <Button
          label="下一页"
          icon={ArrowRight}
          disabled={page >= doc.numPages}
          onClick={() => go(page + 1)}
        />
        <Button
          icon={NotebookPen}
          label="本页笔记"
          aria-pressed={!!note}
          onClick={() => setMode('notes')}
        />
      </div>
      {mark && (
        <MarkEditor
          mark={mark}
          existing={marks.some((m) => m.id === mark.id)}
          close={() => setMark(undefined)}
          save={updateMark}
          remove={() => updateMark()}
        />
      )}
      {tool === 'library' && (
        <ClipToLibrary
          documentId={id}
          title={title}
          page={page}
          referenceText={content}
          close={close}
          note={[selection.current, note, ...onPage.flatMap((m) => [m.quote, m.comment])]
            .filter(Boolean)
            .join('\n\n')}
        />
      )}
      {tool === 'find' && (
        <SearchPdf
          doc={doc}
          ocr={value.ocr}
          close={close}
          go={(n) => {
            close()
            go(n)
          }}
        />
      )}
      {tool === 'bookmarks' && (
        <Dialog title="书签与笔记" onClose={close}>
          {!marks.length && !value.bookmarks.length && !Object.values(value.notes).some(Boolean) && (
            <Empty icon={Bookmark} title="还没有阅读标记">
              <p>点击工具栏书签，或为当前页添加笔记。</p>
            </Empty>
          )}
          <div className="lyx-pdf-hits">
            {marks
              .slice()
              .sort((a, b) => a.page - b.page)
              .map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    close()
                    go(m.page)
                    setMode(m.rect ? 'page' : 'notes')
                  }}
                >
                  <strong>第 {m.page} 页</strong>
                  <span>{(m.comment || m.quote || '框选区域').slice(0, 110)}</span>
                </button>
              ))}
            {Array.from(new Set([...value.bookmarks, ...Object.keys(value.notes).map(Number)]))
              .sort((a, b) => a - b)
              .filter((n) => value.bookmarks.includes(n) || value.notes[n])
              .map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    close()
                    go(n)
                  }}
                >
                  <strong>第 {n} 页</strong>
                  <span>{value.notes[n]?.slice(0, 110) || '书签'}</span>
                </button>
              ))}
          </div>
        </Dialog>
      )}
      {tool === 'assistant' && (
        <Assistant
          title={'精读第 ' + page + ' 页'}
          excerpt={content}
          onClose={close}
          choices={[
            '总结本页中心论点和支持证据',
            '翻译本页为中文，保留专有名词',
            '列出需要回原文核对的研究问题',
          ]}
          onApply={(reply) => {
            annotate(note ? note + '\n\n' + reply : reply)
            setMode('notes')
          }}
          applyLabel="追加到本页笔记"
        />
      )}
    </div>
  )
}

function PagePanel({
  doc,
  page,
  zoom,
  turn,
  marks,
  drawing,
  onEdit,
  onDraw,
}: {
  doc: PDFDocumentProxy
  page: number
  zoom: number
  turn: number
  marks: PdfMark[]
  drawing: boolean
  onEdit: (mark: PdfMark) => void
  onDraw: (rect: PageRect, crop?: Figure) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    const observer = new ResizeObserver(([box]) => setWidth(Math.floor(box.contentRect.width)))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!width) return
    let abandoned = false,
      render: RenderTask | undefined
    setLoading(true)
    setError('')
    void doc
      .getPage(page)
      .then(async (sheet) => {
        if (abandoned) return
        const rotation = (sheet.rotate + turn) % 360
        const normal = sheet.getViewport({ scale: 1, rotation })
        const cssWidth = Math.min(width - 8, 940) * zoom
        const resolution = Math.min(
          2.5,
          window.devicePixelRatio || 1,
          Math.sqrt(7_000_000 / ((cssWidth * cssWidth * normal.height) / normal.width)),
        )
        const viewport = sheet.getViewport({
          scale: Math.max(0.05, (cssWidth * resolution) / normal.width),
          rotation,
        })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        canvas.style.width = Math.max(64, cssWidth) + 'px'
        canvas.style.height = 'auto'
        canvas.setAttribute('aria-label', 'PDF 第 ' + page + ' 页')
        render = sheet.render({ canvas, viewport })
        await render.promise
        if (!abandoned) {
          holder.current?.replaceChildren(canvas)
          frame.current?.scrollTo({ top: 0, left: 0 })
          setLoading(false)
        }
      })
      .catch((e) => {
        if (!abandoned) {
          setError(errorText(e))
          setLoading(false)
        }
      })
    return () => {
      abandoned = true
      render?.cancel()
    }
  }, [doc, page, zoom, turn, width])
  return (
    <div className="lyx-pdf-frame" ref={frame}>
      {loading && (
        <div className="lyx-inline lyx-pdf-loading">
          <LoaderCircle className="lyx-spin" size={17} />
          正在绘制第 {page} 页
        </div>
      )}
      {error && <p className="lyx-error">{error}</p>}
      <div className="lyx-pdf-page" hidden={!!error || loading}>
        <div ref={holder} className="lyx-pdf-canvas" />
        <AnnotationLayer
          marks={marks}
          turn={turn}
          drawing={drawing}
          onEdit={onEdit}
          onDraw={(rect) => {
            const canvas = holder.current?.querySelector('canvas')
            let crop: Figure | undefined
            if (canvas) {
              try {
                crop = regionImage(canvas, turnRect(rect, turn))
              } catch {
                /* The coordinate annotation remains available on a protected canvas. */
              }
            }
            onDraw(rect, crop)
          }}
        />
      </div>
    </div>
  )
}

function SearchPdf({
  doc,
  close,
  go,
  ocr,
}: {
  doc: PDFDocumentProxy
  close: () => void
  go: (page: number) => void
  ocr?: Record<number, string>
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ page: number; excerpt: string }[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  async function search() {
    const term = query.trim().toLowerCase()
    if (!term) return
    const controller = new AbortController()
    abort.current?.abort()
    abort.current = controller
    const hits: { page: number; excerpt: string }[] = []
    setResults([])
    setBusy(true)
    try {
      for (let page = 1; page <= doc.numPages; page++) {
        controller.signal.throwIfAborted()
        setStatus('检索第 ' + page + ' / ' + doc.numPages + ' 页')
        const text = (ocr?.[page] || (await pageText(doc, page))).replace(/\s+/g, ' ')
        const at = text.toLowerCase().indexOf(term)
        if (at >= 0) hits.push({ page, excerpt: text.slice(Math.max(0, at - 35), at + term.length + 48) })
        if (page % 8 === 0) {
          setResults(hits.slice())
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
      setStatus('共 ' + hits.length + ' 页匹配')
    } catch (e) {
      setStatus(controller.signal.aborted ? '检索已停止' : errorText(e))
    } finally {
      setResults(hits)
      setBusy(false)
    }
  }
  return (
    <Dialog title="PDF 全文检索" onClose={close}>
      <div className="lyx-stack">
        <form
          className="lyx-inline"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void search()
          }}
        >
          <input
            className="lyx-flex"
            autoFocus
            value={query}
            placeholder="输入要查找的字词"
            onChange={(e) => setQuery(e.target.value)}
          />
          {busy ? (
            <Button icon={Square} onClick={() => abort.current?.abort()}>
              停止
            </Button>
          ) : (
            <Button type="submit" tone="primary" icon={Search}>
              查找
            </Button>
          )}
        </form>
        <small>{status}</small>
        <div className="lyx-pdf-hits">
          {results.map((hit) => (
            <button key={hit.page} onClick={() => go(hit.page)}>
              <strong>第 {hit.page} 页</strong>
              <span>{hit.excerpt}</span>
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  )
}
