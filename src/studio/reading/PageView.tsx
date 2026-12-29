import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { TextLayer, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { errorText, type PageRect } from '../model'
import type { Page, Reader } from './documents'

export type Span = { text: string; at: number }

/** Use text offsets in the actual DOM runs, not text.indexOf(selected). Two occurrences
 * of the same sentence must remain distinguishable, including across PDF line breaks. */
function boundary(node: Node, offset: number) {
  const element = node instanceof Element ? node : node.parentElement
  const run = element?.closest<HTMLElement>('[data-lyrd-offset]')
  if (!run) return
  const before = document.createRange()
  before.selectNodeContents(run)
  before.setEnd(node, offset)
  return Number(run.dataset.lyrdOffset) + before.toString().length
}
export function selectedText(root: HTMLElement, text: string): Span | undefined {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const start = boundary(range.startContainer, range.startOffset)
  const end = boundary(range.endContainer, range.endOffset)
  if (start != null && end != null) {
    const at = Math.max(0, start)
    const original = text.slice(at, end)
    const value = original.trim()
    if (value) return { text: value, at: at + original.length - original.trimStart().length }
  }
  const selected = range.toString().trim()
  const at = text.indexOf(selected)
  if (selected && at >= 0 && text.lastIndexOf(selected) === at) return { text: selected, at }
}

function center(root: HTMLElement, element: Element) {
  const frame = root.getBoundingClientRect(),
    target = element.getBoundingClientRect()
  root.scrollTop += target.top - frame.top - frame.height * 0.32
  root.scrollLeft += target.left - frame.left + (target.width - frame.width) / 2
}

export function TextView({ body, focus }: { body: string; focus?: Span }) {
  const root = useRef<HTMLDivElement>(null)
  const match = focus && body.slice(focus.at, focus.at + focus.text.length) === focus.text
  useLayoutEffect(() => {
    const container = root.current!
    const target = container.querySelector('mark')
    container.scrollTop = 0
    if (target) center(container, target)
  }, [body, focus?.at, focus?.text])
  return (
    <div className="lyrd-text" ref={root}>
      <p data-lyrd-offset="0">
        {match ? (
          <>
            {body.slice(0, focus.at)}
            <mark>{focus.text}</mark>
            {body.slice(focus.at + focus.text.length)}
          </>
        ) : (
          body
        )}
      </p>
    </div>
  )
}

function positionText(host: HTMLElement, layer: TextLayer, page: Page, focus?: Span) {
  for (const mark of host.querySelectorAll('mark')) {
    const parent = mark.parentElement
    if (parent) parent.textContent = parent.textContent
  }
  for (const [i, div] of layer.textDivs.entries()) {
    const at = page.offsets[i]
    if (at === undefined) continue
    div.dataset.lyrdOffset = String(at)
    if (!focus || at >= focus.at + focus.text.length) continue
    const text = div.textContent ?? ''
    if (at + text.length <= focus.at) continue
    const a = Math.max(0, focus.at - at)
    const b = Math.min(text.length, focus.at + focus.text.length - at)
    const mark = document.createElement('mark')
    mark.textContent = text.slice(a, b)
    div.replaceChildren(text.slice(0, a), mark, text.slice(b))
  }
  return host.querySelector('mark')
}

export function ImageView({
  reader,
  page,
  zoom,
  focus,
  region,
}: {
  reader: Reader
  page: Page
  zoom: number
  focus?: Span
  region?: PageRect
}) {
  const root = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const [width, measure] = useState(0)
  const [loading, wait] = useState(true)
  const [error, problem] = useState('')
  const [textWarning, warn] = useState(false)
  const current = useRef<{ page: Page; layer?: TextLayer } | undefined>(undefined)
  const [drawn, ready] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => measure(Math.round(entry.contentRect.width)))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (width <= 0) return
    let stale = false
    let task: RenderTask | undefined, layer: TextLayer | undefined
    const frame = root.current!,
      host = holder.current!
    const samePage = current.current?.page === page
    const x = samePage ? (frame.scrollLeft + frame.clientWidth / 2) / Math.max(frame.scrollWidth, 1) : 0
    const y =
      samePage && frame.scrollTop > 0
        ? (frame.scrollTop + frame.clientHeight / 2) / Math.max(frame.scrollHeight, 1)
        : 0
    current.current = undefined
    const canvas = document.createElement('canvas')
    const text = document.createElement('div')
    wait(true)
    problem('')
    warn(false)
    void (async () => {
      const pdfPage = await reader.pdf.getPage(page.number)
      if (stale) return
      const base = pdfPage.getViewport({ scale: 1 })
      if (!(base.width > 0 && base.height > 0 && Number.isFinite(base.width + base.height)))
        throw new Error('本页尺寸异常，请使用文字视图核对。')
      const displayWidth = Math.max(80, Math.min(width - 4, 1120) * zoom)
      const scale = displayWidth / base.width
      const view = pdfPage.getViewport({ scale })
      const resolution = Math.min(
        2.5,
        devicePixelRatio || 1,
        Math.sqrt(4_800_000 / (view.width * view.height)),
        5200 / Math.max(view.width, view.height),
      )
      const render = pdfPage.getViewport({ scale: scale * resolution })
      canvas.width = Math.ceil(render.width)
      canvas.height = Math.ceil(render.height)
      canvas.setAttribute('aria-label', `${reader.title} · PDF 第 ${page.number} 页`)
      host.style.width = view.width + 'px'
      host.style.height = view.height + 'px'
      task = pdfPage.render({ canvas, viewport: render, background: '#fff' })
      await task.promise
      if (stale) return
      host.replaceChildren(canvas)
      if (page.content && page.original) {
        try {
          text.className = 'lyrd-layer'
          host.append(text)
          layer = new TextLayer({ textContentSource: page.content, viewport: view, container: text })
          const rotated = view.rotation % 180 !== 0
          const w = rotated ? view.height : view.width
          text.style.width = w + 'px'
          text.style.height = (rotated ? view.width : view.height) + 'px'
          text.style.setProperty('--lyrd-scale', String(scale * pdfPage.userUnit))
          await layer.render()
          if (stale) return
        } catch {
          if (stale) return
          layer?.cancel()
          layer = undefined
          text.remove()
          warn(true)
        }
      } else if (page.original) warn(true)
      current.current = { page, layer }
      frame.scrollTo({
        left: x ? x * frame.scrollWidth - frame.clientWidth / 2 : 0,
        top: y ? y * frame.scrollHeight - frame.clientHeight / 2 : 0,
      })
      ready((value) => value + 1)
      wait(false)
    })().catch((e) => {
      if (!stale) {
        wait(false)
        problem(errorText(e))
      }
    })
    return () => {
      stale = true
      task?.cancel()
      layer?.cancel()
      host.replaceChildren()
      canvas.width = canvas.height = 0
    }
  }, [reader, page, width, zoom])
  // Rechecking or editing a quotation only changes its highlights, never the raster.
  useLayoutEffect(() => {
    const scene = current.current
    if (!scene || scene.page !== page) return
    const host = holder.current!
    let target = scene.layer ? positionText(host, scene.layer, page, focus) : null
    host.querySelector('.lyrd-rect')?.remove()
    if (region) {
      const box = document.createElement('span')
      box.className = 'lyrd-rect'
      Object.assign(box.style, {
        left: region.x * 100 + '%',
        top: region.y * 100 + '%',
        width: region.w * 100 + '%',
        height: region.h * 100 + '%',
      })
      host.append(box)
      target ??= box
    }
    if (target) center(root.current!, target)
  }, [drawn, page, focus?.at, focus?.text, region])
  return (
    <div className="lyrd-image" ref={root} aria-busy={loading}>
      {loading && (
        <span className="lyrd-drawing" role="status">
          <LoaderCircle className="lyx-spin" size={16} />
          正在绘制第 {page.number} 页
        </span>
      )}
      {error && <p className="lyx-error">{error}</p>}
      {textWarning && <p className="lyx-muted">本页请切到文字视图摘录。</p>}
      <div className="lyrd-sheet" ref={holder} />
    </div>
  )
}
