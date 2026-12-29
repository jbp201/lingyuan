import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, FilePlus2, Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { safeError } from '../core/app'
import { loadAttachment } from '../studio/library'
import type { Deck, Work } from '../studio/model'
import { Canvas } from '../studio/slides/Canvas'
import { IconButton, Spinner, errorCaption } from '../ui/primitives'
import { pageTextOnly, type ViewActions } from './model'

function Flip({
  index,
  count,
  select,
  deck,
}: {
  index: number
  count: number
  select: (n: number) => void
  deck?: Deck
}) {
  const [value, edit] = useState(String(index + 1))
  useEffect(() => edit(String(index + 1)), [index])
  const apply = () => {
    const v = Number(value.normalize('NFKC').trim())
    if (Number.isInteger(v) && v >= 1 && v <= count) select(v - 1)
    else edit(String(index + 1))
  }
  return (
    <div className="ly-work-turn">
      <IconButton
        label="上一页"
        icon={ChevronLeft}
        onClick={() => select(index - 1)}
        disabled={index <= 0}
      />
      {deck ? (
        <select aria-label="跳到幻灯片" value={index} onChange={(e) => select(Number(e.target.value))}>
          {deck.slides.map((s, i) => (
            <option value={i} key={i}>
              {i + 1} / {count}　{s.title || '无标题'}
            </option>
          ))}
        </select>
      ) : (
        <div className="ly-work-num">
          <input
            inputMode="numeric"
            value={value}
            aria-label="预览页码"
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') apply()
            }}
            onBlur={apply}
          />
          <span>/ {count}</span>
        </div>
      )}
      <IconButton
        label="下一页"
        icon={ChevronRight}
        onClick={() => select(index + 1)}
        disabled={index >= count - 1}
      />
    </div>
  )
}

function Slides({ deck, initial, remember, quote, open, revise }: ViewActions & { deck: Deck }) {
  const [at, index] = useState(initial?.page ?? deck.active ?? 0)
  const page = Math.min(Math.max(0, at), deck.slides.length - 1)
  const slide = deck.slides[page]
  const nav = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = nav.current
    const card = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (row && card) row.scrollTo({ left: card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2 })
  }, [page])
  if (!slide) return <p className="footnote">暂无可预览的幻灯片。</p>
  const select = (n: number) => {
    index(n)
    remember({ page: n })
  }
  const text = pageTextOnly(slide)
  return (
    <>
      <Flip index={page} count={deck.slides.length} select={select} deck={deck} />
      <div className="ly-side-scroll" key={page}>
        <div className="ly-work-slide">
          <Canvas deck={deck} page={page} />
        </div>
        <div className="ly-side-notes">
          <h3>第 {page + 1} 页 · 页面文字</h3>
          {text ? <p>{text}</p> : <p>这页没有可引用的文字。</p>}
          {slide.notes && (
            <details>
              <summary>讲者备注 · 仅在本机查看</summary>
              <p>{slide.notes}</p>
            </details>
          )}
        </div>
      </div>
      <div className="ly-work-strip" ref={nav} aria-label="演示页缩略图">
        {deck.slides.map((s, i) => (
          <button
            type="button"
            key={i}
            aria-label={'查看第 ' + (i + 1) + ' 页'}
            aria-pressed={i === page}
            title={s.title}
            onClick={() => select(i)}
          >
            {Math.abs(i - page) <= 4 ? (
              <Canvas deck={deck} page={i} />
            ) : (
              <strong>{s.title || '幻灯片'}</strong>
            )}
            <small>{i + 1}</small>
          </button>
        ))}
      </div>
      <div className="ly-side-actions">
        <button className="text-btn" onClick={() => open({ slide: page + 1 })}>
          完整编辑
          <ArrowUpRight size={15} />
        </button>
        <button className="text-btn" onClick={() => revise({ kind: 'slides', page: page + 1 })}>
          只改本页
        </button>
        <button
          className="btn sm"
          disabled={!text.trim()}
          onClick={() => quote({ label: '第 ' + (page + 1) + ' 页 · 不含讲者备注', text })}
        >
          <FilePlus2 size={15} />
          引用本页文字
        </button>
      </div>
    </>
  )
}

function PageImage({ doc, n }: { doc: PDFDocumentProxy; n: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, done] = useState(false)
  const [issue, fail] = useState('')
  useEffect(() => {
    let active = true,
      stop: (() => void) | undefined
    const draw = async () => {
      const page = await doc.getPage(n)
      if (!active || !canvas.current) return
      const raw = page.getViewport({ scale: 1 })
      const scale = Math.min(
        1540 / raw.width,
        Math.sqrt(4500000 / (raw.width * raw.height)),
        3700 / Math.max(raw.width, raw.height),
      )
      const viewport = page.getViewport({ scale })
      const target = canvas.current
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      const render = page.render({ canvas: target, viewport })
      stop = () => render.cancel()
      await render.promise
      if (active) done(true)
    }
    void draw().catch((e) => {
      if (active) fail(safeError(e))
    })
    return () => {
      active = false
      stop?.()
    }
  }, [doc, n])
  return (
    <>
      {!ready && !issue && (
        <span className="ly-work-wait">
          <Spinner />
          读取第 {n} 页…
        </span>
      )}
      {errorCaption(issue)}
      <canvas hidden={!ready} aria-label={'PDF 第 ' + n + ' 页'} ref={canvas} />
    </>
  )
}

function Pdf({ owner, work, initial, remember, quote, open }: ViewActions & { work: Work; owner: string }) {
  const [pdf, load] = useState<PDFDocumentProxy>()
  const [at, index] = useState(initial?.page ?? 0)
  const [zoom, scale] = useState(1)
  const [issue, fail] = useState('')
  const [pending, wait] = useState(false)
  const request = useRef(0)
  const page = Math.min(at, (pdf?.numPages ?? 1) - 1)
  useEffect(() => {
    let disposed = false,
      stop: (() => void) | undefined
    const read = async () => {
      const [{ openPdf }, bytes] = await Promise.all([
        import('../studio/pdf/pdf'),
        loadAttachment(work.id, owner),
      ])
      if (disposed) return
      const job = openPdf(bytes)
      stop = () => void job.destroy().catch(() => {})
      const doc = await job.promise
      if (!disposed) load(doc)
    }
    void read().catch((e) => {
      if (!disposed) fail(safeError(e))
    })
    return () => {
      request.current++
      disposed = true
      stop?.()
    }
  }, [owner, work.id])
  const select = (n: number) => {
    request.current++
    wait(false)
    fail('')
    index(n)
    remember({ page: n })
  }
  const excerpt = async () => {
    if (!pdf || pending) return
    const current = ++request.current
    fail('')
    wait(true)
    try {
      const { pageText } = await import('../studio/pdf/pdf')
      const text = await pageText(pdf, page + 1)
      if (request.current !== current) return
      if (!text.trim()) fail('本页没有可复制的文字。请在阅读器中先识字，再核对结果。')
      else quote({ label: '第 ' + (page + 1) + ' 页 · 原始文字层', text })
    } catch (err) {
      if (request.current === current) fail(safeError(err))
    } finally {
      if (request.current === current) wait(false)
    }
  }
  return (
    <>
      {pdf && (
        <div className="ly-side-pdf-controls">
          <Flip index={page} count={pdf.numPages} select={select} />
          <div className="ly-side-zoom">
            <IconButton
              label="缩小页面"
              icon={Minus}
              size={16}
              disabled={zoom <= 1}
              onClick={() => scale(zoom - 0.25)}
            />
            <button className="text-btn" title="恢复页面宽度" onClick={() => scale(1)}>
              {Math.round(zoom * 100)}%
            </button>
            <IconButton
              label="放大页面"
              icon={Plus}
              size={16}
              disabled={zoom >= 2.5}
              onClick={() => scale(zoom + 0.25)}
            />
          </div>
        </div>
      )}
      <div className="ly-side-scroll" key={page}>
        {pdf ? (
          <div className="ly-side-pdf" style={{ width: zoom * 100 + '%' }}>
            <PageImage key={page} doc={pdf} n={page + 1} />
          </div>
        ) : (
          !issue && (
            <span className="ly-work-wait">
              <Spinner />
              正在打开 PDF…
            </span>
          )
        )}
      </div>
      {errorCaption(issue)}
      <div className="ly-side-actions">
        <button className="text-btn" onClick={() => open({ page: page + 1 })}>
          完整阅读
          <ArrowUpRight size={15} />
        </button>
        <button className="btn sm" disabled={!pdf || pending} onClick={() => void excerpt()}>
          {pending ? <Spinner /> : <FilePlus2 size={15} />}引用本页文字
        </button>
      </div>
    </>
  )
}

export default function Pages(props: ViewActions & { work: Work; owner: string }) {
  const content = props.work.content
  if (content.kind === 'slides') return <Slides {...props} deck={content} />
  if (content.kind === 'pdf') return <Pdf {...props} />
  return null
}
