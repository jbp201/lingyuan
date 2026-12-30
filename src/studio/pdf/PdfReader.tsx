import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  Columns2,
} from 'lucide-react'
import { PermissionFlag, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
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
import { openPdf, pageMapping, rasterPage } from './pdf'
import { budget, regionImage } from '../media'
import { libraryNote, turnRect } from './notebook'
import { markPosition } from './anchors'
import { AnnotationLayer, ClipToLibrary, draftMark, HighlightedText, MarkEditor } from './Annotations'
import type { ReadingSeed } from '../reading/contract'
import { SearchPdf } from './SearchPdf'
import { stampOf } from '../reading/documents'
import { NativeLayer, useSelection, type NativePage, type View } from './proof/NativeLayer'
import { atLocation, type Quote } from './proof/target'
import { ProofBar } from './proof/ProofBar'
import { useTarget } from './proof/useTarget'
import { PdfContents } from './PdfContents'
import './reader.css'

const ReadingRoom = lazy(() => import('../reading'))
const QuoteDialog = lazy(() => import('./proof/QuoteDialog'))

type Mode = 'page' | 'text' | 'notes'
type Tool = 'find' | 'bookmarks' | 'assistant' | 'library'

export default function PdfReader({ value, id, title, change, locator }: EditorProps<PdfNotes>) {
  const { scope, start, notify, run, recognizeText } = useStudio()
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [problem, setProblem] = useState('')
  const [unlock, setUnlock] = useState<{ submit: (p: string) => void; retry: boolean }>()
  const [mode, setMode] = useState<Mode>(
    locator?.pdfTarget?.layer === 'ocr'
      ? 'text'
      : locator?.pdfTarget?.layer === 'annotation'
        ? 'notes'
        : 'page',
  )
  const [tool, setTool] = useState<Tool>()
  const [reading, read] = useState<ReadingSeed>()
  const [zoom, setZoom] = useState(1)
  const [turn, setTurn] = useState(0)
  const [pageInput, setInput] = useState('')
  const [pageContent, setPageContent] = useState<NativePage>()
  const [mark, setMark] = useState<PdfMark>()
  const [overlap, chooseMark] = useState<PdfMark[]>()
  const [useNative, preferNative] = useState(locator?.pdfTarget?.layer === 'pdf')
  const [request, highlight] = useState(locator?.pdfTarget ? locator : undefined)
  const [selected, pick] = useState<Quote>()
  const [intent, quote] = useState<Quote>()
  const [allowed, allow] = useState(false)
  const [stamp, fileStamp] = useState<string>()
  const [lost, missing] = useState(false)
  const [jump, repeat] = useState(0)
  const [drawing, setDrawing] = useState(false)
  const textNode = useRef<HTMLParagraphElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const page = Math.max(1, Math.min(value.page, doc?.numPages ?? value.page))
  const marked = value.bookmarks.includes(page)
  const recognized = value.ocr?.[page]
  const mapped = pageContent?.n === page ? pageContent : undefined
  const original = mapped?.text ?? ''
  const layer = recognized && (!useNative || !original) ? 'ocr' : 'pdf'
  const content = layer === 'ocr' ? recognized! : original
  const locate = useTarget(request, page, doc?.numPages ?? 0, mapped?.text, recognized, stamp)
  const target = locate.state === 'located' ? locate.quote : undefined
  const focus = target?.layer === layer ? target : undefined
  const selectedLayer = mode === 'page' ? 'pdf' : layer
  const selection =
    selected?.page === page &&
    selected.layer === selectedLayer &&
    (selected.layer === 'pdf' ? original : recognized)?.startsWith(selected.text, selected.at)
      ? selected
      : undefined
  const current = selection ?? target
  const nativeFailed = lost || !mapped?.content
  const select = useCallback((q: Quote | undefined) => {
    if (q?.layer === 'pdf') preferNative(true)
    pick(q)
  }, [])
  useSelection(textNode, content, page, layer, mode !== 'page', select)
  function locateQuote(q: Quote) {
    preferNative(q.layer === 'pdf')
    pick(undefined)
    if (q !== target) highlight(atLocation(q))
    repeat((n) => n + 1)
    if (mode === 'page' && (q.layer === 'ocr' || nativeFailed)) setMode('text')
  }
  function capture(q: Quote) {
    quote(undefined)
    preferNative(q.layer === 'pdf')
    setMark(draftMark(q.page, q.text, undefined, { layer: q.layer, offset: q.at }))
  }
  function study(q?: Quote) {
    quote(undefined)
    read({
      kind: 'pdf',
      id,
      page,
      text: q?.text,
      offset: q?.at,
      ocr: q ? q.layer === 'ocr' : layer === 'ocr',
    })
  }
  const note = value.notes[page] ?? ''
  const marks = value.marks || []
  const onPage = useMemo(() => marks.filter((m) => m.page === page), [page, value.marks])
  const unplaced = useMemo(
    () => onPage.filter((m) => m.quote && markPosition(content, layer, m) < 0).length,
    [content, layer, onPage],
  )
  const updateMark = (next?: PdfMark) => {
    if (!mark) return
    const updated = !next
      ? marks.filter((m) => m.id !== mark.id)
      : marks.some((m) => m.id === mark.id)
        ? marks.map((m) => (m.id === mark.id ? next : m))
        : [...marks, next]
    change({ ...value, marks: updated })
    setMark(undefined)
  }
  useEffect(() => {
    pick(undefined)
    missing(false)
  }, [page, mode])
  useEffect(() => {
    if (focus && mode !== 'page')
      textNode.current?.querySelector('[data-pdf-focus]')?.scrollIntoView({ block: 'center' })
  }, [content, mode, focus, jump])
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
      preferNative(false)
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
        if (locator?.pdfTarget?.fileStamp) {
          const current = await stampOf(bytes).catch(() => '')
          if (stop) return
          fileStamp(current)
        }
        task = openPdf(bytes, undefined, true)
        task.onPassword = (submit: (p: string) => void, reason: number) => {
          if (!stop) setUnlock({ submit, retry: reason === 2 })
        }
        const document = await task.promise
        const copy = await document
          .getPermissions()
          .then((flags) => flags === null || flags.has(PermissionFlag.COPY))
          .catch(() => false)
        if (!stop) {
          allow(copy)
          setDoc(document)
        }
      })
      .catch((e) => {
        if (!stop) setProblem(errorText(e))
      })
    return () => {
      stop = true
      void task?.destroy().catch(() => undefined)
    }
  }, [id, scope, locator?.pdfTarget?.fileStamp])

  useEffect(() => {
    let disposed = false
    if (doc)
      void doc
        .getPage(page)
        .then((sheet) => sheet.getTextContent())
        .then((data) => {
          if (disposed) return
          const enable = allowed && data.items.length <= 7500
          const { text, offsets } = pageMapping(data, enable)
          setPageContent({
            n: page,
            text,
            offsets,
            content: enable && text.length <= 120000 ? data : undefined,
          })
        })
        .catch(() => {
          if (!disposed) setPageContent({ n: page, text: '', offsets: [] })
        })
    return () => {
      disposed = true
    }
  }, [doc, page, allowed])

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
          onChange={(next) => {
            if (selection) highlight(atLocation(selection))
            setMode(next)
          }}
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
            onClick={() => (selection ? capture(selection) : setMark(draftMark(page)))}
          >
            摘录
          </Button>
        )}
        <Button icon={Columns2} onMouseDown={(e) => e.preventDefault()} onClick={() => study(selection)}>
          多篇研读
        </Button>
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
          native={mapped}
          focus={target?.layer === 'pdf' ? target : undefined}
          select={select}
          lost={missing}
          jump={jump}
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
                    <small>
                      {m.rect ? '框选标记' : '文字摘录'}
                      {m.quote && markPosition(content, layer, m) < 0 && ' · 当前文字未定位'}
                    </small>
                    {m.crop && <img className="lyx-mark-image" src={m.crop.data} alt="PDF 框选区域" />}
                    <span>{m.quote}</span>
                    <strong>{m.comment}</strong>
                  </button>
                ))}
              </div>
            )}
            {recognized && original && (
              <Tabs<'pdf' | 'ocr'>
                label="本页文字来源"
                value={layer}
                onChange={(source) => preferNative(source === 'pdf')}
                options={[
                  ['pdf', '原始文字层'],
                  ['ocr', '识别文字'],
                ]}
              />
            )}
            {layer === 'ocr' && (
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
            {mode === 'text' && content && unplaced > 0 && (
              <div className="lyx-line lyx-notice">
                <span>{unplaced} 条摘录未在当前文字中定位，请核对出现位置。</span>
                <Button onClick={() => setMode('notes')}>查看笔记</Button>
              </div>
            )}
            {content ? (
              <p ref={textNode} data-lyrd-offset="0">
                <HighlightedText
                  text={content}
                  layer={layer}
                  marks={onPage}
                  focus={focus}
                  edit={(matches) => (matches.length === 1 ? setMark(matches[0]) : chooseMark(matches))}
                />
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
      {!drawing && (
        <ProofBar
          result={locate}
          page={page}
          current={current}
          mode={mode}
          layer={layer}
          fallback={nativeFailed}
          selected={!!selection}
          blocked={!allowed}
          body={request?.pdfTarget?.layer === 'ocr' ? (recognized ?? '') : original}
          choose={locateQuote}
          go={() => {
            if (current) locateQuote(current)
          }}
          quote={() => {
            if (allowed && current && (mode === 'page' || current.layer === layer)) quote(current)
          }}
          clear={() => {
            highlight(undefined)
            pick(undefined)
            document.getSelection()?.removeAllRanges()
          }}
        />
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
      {intent && allowed && intent.page === page && (
        <Suspense fallback={null}>
          <QuoteDialog
            id={id}
            title={title}
            quote={intent}
            back={locator?.pdfTarget?.back}
            body={intent.layer === 'pdf' ? original : (recognized ?? '')}
            close={() => quote(undefined)}
            mark={capture}
            read={study}
          />
        </Suspense>
      )}
      {overlap && (
        <Dialog title="此处的批注" onClose={() => chooseMark(undefined)}>
          <div className="lyx-mark-list">
            {overlap.map((m) => (
              <button
                key={m.id}
                type="button"
                className={'lyx-color-' + m.color}
                onClick={() => {
                  chooseMark(undefined)
                  setMark(m)
                }}
              >
                <span>{m.quote}</span>
                <strong>{m.comment}</strong>
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {mark && (
        <MarkEditor
          mark={mark}
          text={content}
          layer={layer}
          existing={marks.some((m) => m.id === mark.id)}
          close={() => setMark(undefined)}
          save={updateMark}
          remove={() => updateMark()}
        />
      )}
      {reading && (
        <Suspense fallback={null}>
          <ReadingRoom seed={reading} close={() => read(undefined)} />
        </Suspense>
      )}
      {tool === 'library' && (
        <ClipToLibrary
          documentId={id}
          title={title}
          page={page}
          referenceText={content}
          close={close}
          note={libraryNote(selection?.text ?? '', layer, note, onPage)}
        />
      )}
      {tool === 'find' && (
        <SearchPdf
          doc={doc}
          ocr={value.ocr}
          nativeFirst={useNative}
          close={close}
          go={(n, hit) => {
            close()
            go(n)
            pick(undefined)
            highlight(atLocation({ page: n, at: hit.at, text: hit.text, layer: hit.ocr ? 'ocr' : 'pdf' }))
            preferNative(!hit.ocr)
            setMode(hit.ocr || mode !== 'page' ? 'text' : 'page')
          }}
        />
      )}
      {tool === 'bookmarks' && (
        <Dialog title="书签与笔记" onClose={close}>
          <details className="lyx-details">
            <summary>PDF 目录与章节</summary>
            <PdfContents
              doc={doc}
              go={(n) => {
                close()
                go(n)
                highlight(undefined)
                setMode('page')
              }}
            />
          </details>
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
                    pick(undefined)
                    if (m.textAnchor && m.quote) {
                      preferNative(m.textAnchor.layer === 'pdf')
                      highlight(
                        atLocation({
                          page: m.page,
                          at: m.textAnchor.offset,
                          text: m.quote,
                          layer: m.textAnchor.layer,
                        }),
                      )
                    } else highlight(undefined)
                    setMode(m.rect || m.textAnchor?.layer === 'pdf' ? 'page' : 'notes')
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
  native,
  focus,
  select,
  lost,
  jump,
  marks,
  drawing,
  onEdit,
  onDraw,
}: {
  doc: PDFDocumentProxy
  page: number
  zoom: number
  turn: number
  native?: NativePage
  focus?: Quote
  select: (q: Quote | undefined) => void
  lost: (value: boolean) => void
  jump: number
  marks: PdfMark[]
  drawing: boolean
  onEdit: (mark: PdfMark) => void
  onDraw: (rect: PageRect, crop?: Figure) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [surface, drawn] = useState<{ page: number; view: View }>()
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
        const cssWidth = Math.max(64, Math.min(width - 8, 940) * zoom)
        const view = sheet.getViewport({ scale: cssWidth / normal.width, rotation })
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
        canvas.style.width = view.width + 'px'
        canvas.style.height = view.height + 'px'
        canvas.setAttribute('aria-label', 'PDF 第 ' + page + ' 页')
        render = sheet.render({ canvas, viewport })
        await render.promise
        if (!abandoned) {
          holder.current?.replaceChildren(canvas)
          frame.current?.scrollTo({ top: 0, left: 0 })
          drawn({ page, view })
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
        {!error && !loading && surface?.page === page && native?.content && native.text && (
          <NativeLayer
            page={native}
            view={surface.view}
            frame={frame}
            active={focus}
            drawing={drawing}
            select={select}
            lost={lost}
            jump={jump}
          />
        )}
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
