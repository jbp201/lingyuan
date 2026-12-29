import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, ZoomIn, ChevronLeft, ChevronRight } from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { Button } from '../../shared'
import { openPdf } from '../../pdf/pdf'
import { perMM, names, fixed, type Product } from './model'

type Crop = { x: number; y: number; w: number; h: number; flip: boolean }
export default function Proof({
  product,
  ready,
  flags,
  reset,
}: {
  product: Product
  ready: (value: boolean) => void
  flags: Map<number, string>
  reset: () => void
}) {
  const [doc, load] = useState<PDFDocumentProxy>()
  const [index, page] = useState(0)
  const [position, choose] = useState(0)
  const [detail, view] = useState(false)
  const [zoom, scale] = useState(false)
  const [issue, fail] = useState('')
  const [rendered, finish] = useState<object>()
  const a = useRef<HTMLCanvasElement>(null)
  const b = useRef<HTMLCanvasElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const { plan } = product.decision
  const { paper, geometry, pages } = plan
  const tent = paper.template === 'tent'
  const placements = pages[index]
  const item = placements[position] ?? placements[0]
  const card = item.person
  const proof = product.proof.get(card.row)!
  const checks = useMemo(
    () =>
      pages.flatMap((page, index) =>
        page.flatMap((item, slot) => {
          if (item.copy !== 0) return []
          const row = item.person.row
          const reasons = [
            flags.get(row),
            product.proof.get(row)?.compact ? '主文字缩小或换行' : '',
          ].filter(Boolean)
          return reasons.length ? [{ index, slot, row, note: reasons.join(' · ') }] : []
        }),
      ),
    [pages, flags, product],
  )
  const cursor = detail ? checks.findIndex((c) => c.row === card.row) : -1
  function peek() {
    const next = checks[(cursor + 1) % checks.length]
    page(next.index)
    choose(next.slot)
    view(true)
    scale(false)
  }
  const token = useMemo(
    () => ({ doc, index, position, detail, zoom }),
    [doc, index, position, detail, zoom],
  )
  const busy = rendered !== token && !issue
  useEffect(() => {
    let live = true
    ready(false)
    const task = openPdf(product.bytes)
    void task.promise
      .then((opened) => {
        if (!live) return
        if (opened.numPages !== pages.length) throw Error('生成页数与计划不符。')
        load(opened)
      })
      .catch(() => {
        if (live) fail('生成的文件未能打开，请重新生成。')
      })
    return () => {
      live = false
      void task.destroy().catch(() => {})
    }
  }, [product, ready, pages.length])
  useEffect(() => {
    if (!doc) return
    let live = true
    let drawing: RenderTask | undefined
    ready(false)
    fail('')
    holder.current?.scrollTo({ left: 0, top: 0 })
    const render = async () => {
      const pdfPage = await doc.getPage(index + 1)
      const x = item.x,
        y = item.y,
        w = paper.width,
        h = geometry.panel
      const crops: Crop[] = detail
        ? [{ x, y: tent ? y + h : y, w, h, flip: false }, ...(tent ? [{ x, y, w, h, flip: true }] : [])]
        : [{ x: 0, y: 0, w: geometry.width, h: geometry.height, flip: false }]
      for (const [number, crop] of crops.entries()) {
        if (!live) return
        const target = number ? b.current : a.current
        if (!target) return
        const length = detail ? (tent ? 1280 : 1500) : zoom ? 2400 : 1750
        const units = length / Math.max(crop.w, crop.h)
        const viewport = pdfPage.getViewport({ scale: units / perMM })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(crop.w * units)
        canvas.height = Math.ceil(crop.h * units)
        const transform = crop.flip
          ? [-1, 0, 0, -1, (crop.x + crop.w) * units, (crop.y + crop.h) * units]
          : [1, 0, 0, 1, -crop.x * units, -crop.y * units]
        try {
          drawing = pdfPage.render({ canvas, viewport, transform, background: '#fff' })
          await drawing.promise
          if (!live) return
          target.width = canvas.width
          target.height = canvas.height
          const ctx = target.getContext('2d', { alpha: false })
          if (!ctx) throw Error('无法显示 PDF。')
          ctx.drawImage(canvas, 0, 0)
        } finally {
          canvas.width = canvas.height = 1
        }
      }
      pdfPage.cleanup()
      if (live) {
        finish(token)
        ready(true)
      }
    }
    void render().catch(() => {
      if (live) fail('本页预览失败，请减少数量或重新生成。')
    })
    return () => {
      live = false
      drawing?.cancel()
    }
  }, [token, doc, index, item, detail, zoom, paper, geometry, tent, ready])
  function turn(next: number) {
    page(next)
    choose(0)
  }
  return (
    <div className="lycard-proof">
      <div className="lycard-proof-tools">
        <div className="lycard-switch" role="group" aria-label="成品查看方式">
          <button
            aria-pressed={!detail}
            onClick={() => {
              view(false)
              scale(false)
            }}
          >
            整页
          </button>
          <button
            aria-pressed={detail}
            onClick={() => {
              view(true)
              scale(false)
            }}
          >
            {tent ? '折后两面' : '看单张'}
          </button>
        </div>
        <div className="lycard-pager">
          <Button
            label="上一页"
            icon={ChevronLeft}
            disabled={index === 0}
            onClick={() => turn(index - 1)}
          />
          <select value={index} aria-label="PDF 页码" onChange={(e) => turn(Number(e.target.value))}>
            {pages.map((_, i) => (
              <option value={i} key={i}>
                {i + 1} / {pages.length}
              </option>
            ))}
          </select>
          <Button
            label="下一页"
            icon={ChevronRight}
            disabled={index + 1 >= pages.length}
            onClick={() => turn(index + 1)}
          />
        </div>
        <Button
          label={zoom ? '适配纸面' : '放大预览'}
          icon={zoom ? Maximize2 : ZoomIn}
          onClick={() => scale(!zoom)}
        />
      </div>
      <div
        className="lycard-proof-pan"
        ref={holder}
        data-detail={detail}
        data-both={detail && tent}
        data-zoom={zoom}
        aria-busy={busy}
      >
        {busy && <span role="status">正在显示实际 PDF…</span>}
        {issue && (
          <span role="alert">
            {issue}{' '}
            <Button tone="outline" onClick={reset}>
              返回排版
            </Button>
          </span>
        )}
        <div className="lycard-film" hidden={busy || !!issue}>
          <figure>
            {detail && tent && <figcaption>正面 · 下半面</figcaption>}
            <canvas ref={a} aria-label={detail ? '正面原图' : '实际 A4 页面'} />
          </figure>
          {detail && tent && (
            <figure>
              <figcaption>对面 · 上半面转正查看</figcaption>
              <canvas ref={b} aria-label="折后的对面原图" />
            </figure>
          )}
        </div>
      </div>
      <div className="lycard-key">
        <div className="lycard-row">
          <select
            aria-label="本页格位"
            value={position}
            onChange={(e) => {
              choose(Number(e.target.value))
              view(true)
              scale(false)
            }}
          >
            {placements.map((p, i) => (
              <option key={p.position} value={i}>
                第 {p.position + 1} 格 · 第 {p.person.row + 1} 行 · {p.person.name}
                {paper.copies > 1 ? ' · 第 ' + (p.copy + 1) + ' 张' : ''}
              </option>
            ))}
          </select>
          <small>
            主文字 {fixed(proof.size)} 磅 · {proof.lines} 行
          </small>
        </div>
        {!!checks.length && (cursor < 0 || checks.length > 1) && (
          <button className="lycard-peek" onClick={peek} aria-label="查看下一条待核记录">
            {cursor < 0
              ? '逐项核对 ' + checks.length + ' 行'
              : cursor + 1 + ' / ' + checks.length + ' 下一项'}
            <ChevronRight size={14} />
          </button>
        )}
        <details>
          <summary>{cursor < 0 ? '核对此格文字与位置' : '核对 · ' + checks[cursor].note}</summary>
          {cursor >= 0 && (
            <p className="lycard-alert">
              原表第 {card.row + 1} 行 · {checks[cursor].note}
            </p>
          )}
          <p>
            距纸左 {fixed(item.x)} mm，距纸顶 {fixed(item.y)} mm。
            {tent ? '上半面旋转 180°，对折后两面朝外。' : ''}
          </p>
          {card.fields.map((f) => (
            <p key={f.slot}>
              <b>
                {f.address} · {names[f.slot]}
              </b>
              　{f.display || '空白，不印'}
              {f.original ? '（补零前 ' + f.original + '）' : ''}
            </p>
          ))}
        </details>
      </div>
    </div>
  )
}
