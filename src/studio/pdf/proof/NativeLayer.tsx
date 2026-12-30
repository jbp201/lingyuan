import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { TextLayer, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PageContent } from '../pdf'
import { center, positionText, selectedText } from './runs'
import type { Layer, Quote } from './target'
import './layer.css'

export type NativePage = { n: number; text: string; offsets: number[]; content?: PageContent }
export type View = ReturnType<PDFPageProxy['getViewport']>

export function useSelection(
  host: RefObject<HTMLElement | null>,
  text: string,
  page: number,
  layer: Layer,
  enabled: boolean,
  select: (q: Quote | undefined) => void,
) {
  useEffect(() => {
    if (!enabled || !text) return
    const change = () => {
      const root = host.current,
        range = document.getSelection()
      if (!root || !range?.rangeCount || !root.contains(range.getRangeAt(0).commonAncestorContainer)) return
      const value = selectedText(root, text)
      select(value ? { ...value, layer, page } : undefined)
    }
    document.addEventListener('selectionchange', change)
    return () => document.removeEventListener('selectionchange', change)
  }, [host, text, page, layer, enabled, select])
}

type Props = {
  page: NativePage
  view: View
  frame: RefObject<HTMLElement | null>
  active?: Quote
  select: (q: Quote | undefined) => void
  lost: (value: boolean) => void
  drawing: boolean
  jump: number
}

/** Reuse the reading room's exact PDF.js runs. Annotation overlays remain
 * separate so the selection tint never becomes a part of a captured image. */
export function NativeLayer({ page, view, frame, active, select, lost, drawing, jump }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, done] = useState<{ layer: TextLayer; view: View; page: NativePage }>()
  useSelection(
    host,
    page.text,
    page.n,
    'pdf',
    !drawing && ready?.view === view && ready.page === page,
    select,
  )
  useEffect(() => {
    const node = host.current!
    let live = true
    let layer: TextLayer | undefined
    node.replaceChildren()
    lost(false)
    void (async () => {
      if (!page.content) throw Error()
      layer = new TextLayer({ container: node, viewport: view, textContentSource: page.content })
      const rotated = view.rotation % 180 !== 0
      node.style.width = (rotated ? view.height : view.width) + 'px'
      node.style.height = (rotated ? view.width : view.height) + 'px'
      node.style.setProperty('--lyrd-scale', String(view.scale * view.userUnit))
      await layer.render()
      if (!live) return
      // No best-guess overlay if PDF.js omitted runs or changed their text.
      if (layer.textDivs.length !== page.offsets.length) throw Error()
      for (const [i, div] of layer.textDivs.entries()) {
        const at = page.offsets[i],
          s = div.textContent ?? ''
        const start = Math.max(0, at),
          end = Math.min(page.text.length, at + s.length)
        if (end > start && s.slice(start - at, end - at) !== page.text.slice(start, end)) throw Error()
      }
      done({ layer, view, page })
    })().catch(() => {
      if (!live) return
      node.replaceChildren()
      lost(true)
    })
    return () => {
      live = false
      layer?.cancel()
      node.replaceChildren()
    }
  }, [page, view, lost])
  useLayoutEffect(() => {
    if (!ready || ready.view !== view || ready.page !== page || !host.current) return
    const root = host.current
    const target = positionText(root, ready.layer, page, active)
    if (active) {
      const shown = Array.from(root.querySelectorAll('mark'), (m) => m.textContent ?? '').join('')
      if (!target || shown.replace(/\s/g, '') !== active.text.replace(/\s/g, '')) {
        positionText(root, ready.layer, page)
        lost(true)
        return
      }
      if (frame.current) center(frame.current, target)
    }
    lost(false)
  }, [ready, view, page, frame, active?.text, active?.at, jump, lost])
  return <div className="lyrd-layer" ref={host} data-selectable={!drawing} />
}
