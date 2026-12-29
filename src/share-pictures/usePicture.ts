import { useEffect, useMemo, useState } from 'react'
import { render } from './art'
import { layout, type Layout } from './layout'
import type { Content, Cover, Excerpt, Style } from './model'
import { prepare } from './privacy'

type Input = { rows: Excerpt[]; style: Style }
export type Gallery = { layout: Layout; stats: Omit<Content, 'rows' | 'title'>; count: number }
export type ImagePage = { gallery: Gallery; index: number; covers: Cover[]; blob: Blob; url: string }
type PlanState = { input: Input; gallery?: Gallery; error?: string }
type Frame = { gallery: Gallery; index: number; covers: Cover[] }
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : '图片生成失败，请减少文字或改用分页图。'

/** The view and all output buttons refer to the identical latest PNG.
 * Changing text, page, style or concealment immediately invalidates it. */
export function usePicture(rows: Excerpt[], style: Style, visible: boolean, page: number, covers: Cover[]) {
  const input = useMemo(() => ({ rows, style }), [rows, style])
  const [state, setState] = useState<PlanState>()
  const [pixel, setPixel] = useState<{ frame: Frame; image?: ImagePage; error?: string }>()
  const [attempt, bump] = useState(0)
  const ready = state?.input === input ? state : undefined
  const gallery = ready?.gallery
  const index = gallery ? Math.min(gallery.layout.pages.length - 1, Math.max(0, page)) : 0
  const frame = useMemo(
    () => (visible && gallery ? { gallery, index, covers } : undefined),
    [gallery, index, covers, visible],
  )
  useEffect(() => {
    if (!visible || ready) return
    const controller = new AbortController()
    const signal = controller.signal
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const content = prepare(rows, style)
          const book = await layout(content, style, signal)
          signal.throwIfAborted()
          const { masks, links, edits, images } = content
          setState({
            input,
            gallery: { layout: book, stats: { masks, links, edits, images }, count: rows.length },
          })
        } catch (e) {
          if (!signal.aborted) setState({ input, error: errorText(e) })
        }
      })()
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [input, rows, style, ready, visible, attempt])
  useEffect(() => {
    if (!frame || !visible) return
    const controller = new AbortController()
    let url: string | undefined
    void render(frame.gallery.layout, frame.index, controller.signal, frame.covers)
      .then((blob) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPixel({ frame, image: { ...frame, blob, url } })
      })
      .catch((e) => {
        if (!controller.signal.aborted) setPixel({ frame, error: errorText(e) })
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [frame, visible, attempt])
  const current = frame && pixel?.frame === frame ? pixel : undefined
  return {
    gallery,
    index,
    image: visible ? current?.image : undefined,
    error: ready?.error || current?.error,
    retry: () => {
      setState(undefined)
      setPixel(undefined)
      bump((i) => i + 1)
    },
  }
}
