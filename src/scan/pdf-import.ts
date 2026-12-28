import { useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

export type PdfPrompt =
  | { kind: 'password'; name: string; invalid: boolean; answer: (value?: string) => void }
  | { kind: 'pages'; name: string; doc: PDFDocumentProxy; answer: (pages?: number[]) => void }

export function isPdf(file: File) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

// Never import a PDF object tree, extracted text, actions or attachment streams into a scan.
// Both the picker and the saved source use the same PDF.js rendering path.
export async function pdfImage(doc: PDFDocumentProxy, n: number, edge: number, signal: AbortSignal) {
  const page = await doc.getPage(n)
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  const base = page.getViewport({ scale: 1 })
  const ratio = Math.min(4, edge / Math.max(base.width, base.height))
  const viewport = page.getViewport({ scale: ratio })
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  try {
    const render = page.render({ canvas, viewport, background: '#fff' })
    const cancel = () => render.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      await render.promise
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    signal.throwIfAborted()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', edge > 500 ? 0.96 : 0.8),
    )
    if (!blob) throw new Error(`无法读取 PDF 第 ${n} 页。`)
    signal.throwIfAborted()
    return blob
  } finally {
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}

type AddImage = (file: File, n: number, total: number) => Promise<void>

export function usePdfImport() {
  const [prompt, setPrompt] = useState<PdfPrompt>()

  function ask<T>(signal: AbortSignal, create: (answer: (value?: T) => void) => PdfPrompt) {
    return new Promise<T | undefined>((resolve) => {
      if (signal.aborted) return resolve(undefined)
      let settled = false
      const cancel = () => answer()
      function answer(value?: T) {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', cancel)
        setPrompt(undefined)
        resolve(value)
      }
      signal.addEventListener('abort', cancel, { once: true })
      setPrompt(create(answer))
    })
  }

  async function importPdf(file: File, signal: AbortSignal, add: AddImage) {
    if (!file.size || file.size > 50 * 1024 * 1024) throw new Error('请选择有效的 PDF，单份最大 50 MB。')
    const { openPdf } = await import('../studio/pdf/pdf')
    signal.throwIfAborted()
    const bytes = new Uint8Array(await file.arrayBuffer())
    signal.throwIfAborted()
    const task = openPdf(bytes)
    const name = file.name
    let cancelled = false
    let tried = false
    task.onPassword = (update: (value: string | Error) => void) => {
      void ask<string>(signal, (answer) => ({ kind: 'password', name, invalid: tried, answer })).then(
        (password) => {
          tried = true
          cancelled = password === undefined
          update(password ?? new Error('已取消打开 PDF。'))
        },
      )
    }
    let destroyed: Promise<void> | undefined
    const stop = () => {
      destroyed ??= task.destroy().catch(() => {})
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      const doc = await task.promise.catch(() => {
        if (!cancelled) throw new Error('无法打开这份 PDF，请检查文件是否完整。')
      })
      if (!doc || cancelled) return
      const chosen = await ask<number[]>(signal, (answer) => ({ kind: 'pages', name, doc, answer }))
      if (!chosen) return
      for (const [index, n] of chosen.entries()) {
        signal.throwIfAborted()
        const image = await pdfImage(doc, n, 2480, signal)
        await add(new File([image], `PDF 第 ${n} 页.jpg`, { type: 'image/jpeg' }), index, chosen.length)
      }
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
      await destroyed
    }
  }
  return { prompt, importPdf }
}
