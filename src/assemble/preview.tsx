import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, FileWarning, ZoomIn, ZoomOut } from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { PDFDocumentLoadingTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Deck, Sheet, Source } from './pages'

async function render(
  task: PDFDocumentLoadingTask,
  source: Source,
  sheet: Sheet,
  edge: number,
  signal: AbortSignal,
) {
  const doc = await task.promise
  signal.throwIfAborted()
  if (doc.numPages !== source.count) throw new Error('原件页数已改变。')
  const { AnnotationMode } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const page = await doc.getPage(sheet.n)
  const canvas = document.createElement('canvas')
  try {
    signal.throwIfAborted()
    const rotation = (page.rotate + sheet.turn) % 360
    const base = page.getViewport({ rotation, scale: 1 })
    const scale = Math.min(5, edge / Math.max(base.width, base.height))
    const viewport = page.getViewport({ rotation, scale })
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    // Use the same annotation policy as the output, including on the enlarged preview.
    const job = page.render({
      canvas,
      viewport,
      annotationMode: AnnotationMode.DISABLE,
      background: '#fff',
    })
    const cancel = () => job.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      await job.promise
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    signal.throwIfAborted()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', edge > 500 ? 0.95 : 0.86),
    )
    if (!blob) throw new Error('无法生成预览。')
    return blob
  } finally {
    canvas.width = canvas.height = 0
    page.cleanup()
  }
}

/** Serialize renders, reuse one open document for neighboring pages and release it when idle. */
export class Previewer {
  #current?: { file: File; task: PDFDocumentLoadingTask }
  #tail = Promise.resolve()
  #timer?: number
  clear = async () => {
    window.clearTimeout(this.#timer)
    const handle = this.#current
    this.#current = undefined
    await handle?.task.destroy().catch(() => {})
  }
  image(source: Source, page: Sheet, large: boolean, signal: AbortSignal) {
    const result = this.#tail.then(async () => {
      signal.throwIfAborted()
      window.clearTimeout(this.#timer)
      if (this.#current?.file !== source.file) {
        await this.clear()
        const { openPdf } = await import('../studio/pdf/pdf')
        signal.throwIfAborted()
        const bytes = new Uint8Array(await source.file.arrayBuffer())
        signal.throwIfAborted()
        this.#current = { file: source.file, task: openPdf(bytes) }
      }
      try {
        return await render(this.#current.task, source, page, large ? 1550 : 320, signal)
      } finally {
        this.#timer = window.setTimeout(this.clear, 1500)
      }
    })
    this.#tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
}

export function Preview({
  renderer,
  source,
  page,
  large = false,
}: {
  renderer: Previewer
  source: Source
  page: Sheet
  large?: boolean
}) {
  const host = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(large)
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (seen) return
    const watch = new IntersectionObserver(
      ([item]) => {
        if (item.isIntersecting) setSeen(true)
      },
      { rootMargin: '160px' },
    )
    watch.observe(host.current!)
    return () => watch.disconnect()
  }, [seen])
  useEffect(() => {
    if (!seen) return
    const controller = new AbortController()
    let created: string | undefined
    setUrl(undefined)
    void renderer
      .image(source, page, large, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return
        created = URL.createObjectURL(blob)
        setUrl(created)
      })
      .catch(() => {
        if (!controller.signal.aborted) setUrl('')
      })
    return () => {
      controller.abort()
      if (created) URL.revokeObjectURL(created)
    }
  }, [renderer, source, page, seen, large])
  return (
    <span className="lyasm-image" ref={host}>
      {url ? (
        <img alt="" src={url} draggable={false} />
      ) : url === '' ? (
        <span className="lyasm-failed">
          <FileWarning size={18} />
          预览失败，请核对原件
        </span>
      ) : (
        <Spinner />
      )}
    </span>
  )
}

export function Enlarged({
  deck,
  index,
  go,
  toggle,
  close,
}: {
  deck: Deck
  index: number
  go: (i: number) => void
  toggle: (page: Sheet) => void
  close: () => void
}) {
  const [renderer] = useState(() => new Previewer())
  const [zoom, setZoom] = useState(false)
  const page = deck.pages[index]
  const source = deck.sources.find((s) => s.id === page.source)!
  const selected = deck.picked.has(page.id)
  useEffect(
    () => () => {
      void renderer.clear()
    },
    [renderer],
  )
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft' && index > 0) go(index - 1)
      if (e.key === 'ArrowRight' && index + 1 < deck.pages.length) go(index + 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, go, deck.pages.length])
  return (
    <Modal
      title={`卷内第 ${index + 1} 页 / ${deck.pages.length}`}
      extra="lyasm-modal lyasm-enlarged"
      wide
      close={close}
      foot={
        <>
          <IconButton
            label={zoom ? '适合窗口' : '放大预览'}
            icon={zoom ? ZoomOut : ZoomIn}
            onClick={() => setZoom(!zoom)}
          />
          <IconButton
            label="上一页"
            icon={ArrowLeft}
            onClick={() => go(index - 1)}
            disabled={index === 0}
          />
          <button
            className={'btn ' + (selected ? 'primary' : '')}
            aria-pressed={selected}
            onClick={() => toggle(page)}
          >
            {selected && <Check size={16} />}
            {selected ? '已选中' : '选中本页'}
          </button>
          <IconButton
            label="下一页"
            icon={ArrowRight}
            onClick={() => go(index + 1)}
            disabled={index === deck.pages.length - 1}
          />
        </>
      }
    >
      <p className="lyasm-caption" title={source.file.name}>
        {page.source} · 原第 {page.n} 页{page.turn ? ` · 已转 ${page.turn}°` : ''} · {source.file.name}
      </p>
      <div key={page.id} className="lyasm-big" data-zoom={zoom}>
        <Preview renderer={renderer} page={page} source={source} large />
      </div>
    </Modal>
  )
}
