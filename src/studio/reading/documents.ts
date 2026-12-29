import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createStudioItem, flushStudioItem, loadAttachment, loadWork } from '../library'
import { readLocalFile } from '../ingest'
import type { PdfNotes } from '../model'
import { openPdf, pageMapping, type PageContent } from '../pdf/pdf'
import { id, type Material } from './model'

export interface Reader {
  id: string
  title: string
  notes: PdfNotes
  stamp: string
  pdf: PDFDocumentProxy
  close: () => Promise<void>
}
export interface Page {
  number: number
  original: string
  ocr: string
  content?: PageContent
  offsets: number[]
}
export const check = (signal: AbortSignal) => signal.throwIfAborted()
export async function stampOf(value: Uint8Array | string) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const view =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes)
  const hash = await crypto.subtle.digest('SHA-256', view)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}

async function inspect(bytes: Uint8Array, signal: AbortSignal, consume: boolean) {
  check(signal)
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-'))
    throw new Error('未找到 PDF 文件头。')
  const job = openPdf(bytes, undefined, consume)
  let closing: Promise<void> | undefined
  const close = () => {
    signal.removeEventListener('abort', close)
    return (closing ??= job.destroy().catch(() => {}))
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    const pdf = await job.promise.catch(() => {
      throw new Error('无法打开该 PDF。需要密码的文件请在单篇阅读器中查看。')
    })
    const { PermissionFlag } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const permissions = await pdf.getPermissions()
    check(signal)
    if (permissions && !permissions.has(PermissionFlag.COPY))
      throw new Error('这份 PDF 限制文字复制。请选择允许摘录的文件。')
    return { pdf, close }
  } catch (e) {
    await close()
    throw e
  }
}

export async function original(scope: string, file: string, signal: AbortSignal) {
  check(signal)
  await flushStudioItem(file, scope)
  check(signal)
  const work = await loadWork(file, scope)
  check(signal)
  if (work.content.kind !== 'pdf') throw new Error('这份 PDF 已不存在，请重新选择原件。')
  return { title: work.title, notes: work.content }
}

export async function readDocument(scope: string, file: string, signal: AbortSignal): Promise<Reader> {
  const { title, notes } = await original(scope, file, signal)
  const bytes = await loadAttachment(file, scope)
  check(signal)
  const stamp = await stampOf(bytes)
  const handle = await inspect(bytes, signal, true)
  return { id: file, notes, stamp, title, ...handle }
}

export function asMaterial(reader: Reader, page = reader.notes.page): Material {
  const pages = reader.pdf.numPages
  return {
    id: reader.id,
    checksum: reader.stamp,
    title: reader.title,
    pages,
    last: Math.max(1, Math.min(pages, Math.floor(page) || 1)),
  }
}

export async function localPdf(
  scope: string,
  file: File,
  signal: AbortSignal,
  expected?: string,
): Promise<Material> {
  check(signal)
  const input = await readLocalFile(file)
  check(signal)
  const checksum = await stampOf(input.bytes)
  if (expected && checksum !== expected)
    throw new Error('文件内容与摘录时不同，未导入或修改关联。请找回同一版原件。')
  const handle = await inspect(input.bytes, signal, false)
  const pages = handle.pdf.numPages
  await handle.close()
  check(signal)
  const summary = await createStudioItem(
    {
      id: id(),
      kind: 'pdf',
      file: { name: input.name.replace(/\.pdf$/i, '') + '.pdf', bytes: input.bytes },
    },
    scope,
  )
  return { id: summary.id, title: summary.title, pages, last: 1, checksum }
}

export async function readPage(
  reader: Reader,
  n: number,
  signal: AbortSignal,
  layer = false,
): Promise<Page> {
  check(signal)
  if (!Number.isInteger(n) || n < 1 || n > reader.pdf.numPages) throw new Error('原件内没有这个页码。')
  const sheet = await reader.pdf.getPage(n)
  try {
    check(signal)
    const content = await sheet.getTextContent().catch(() => undefined)
    check(signal)
    const render = !!content && layer && content.items.length <= 6000
    const mapping = content ? pageMapping(content, render) : { text: '', offsets: [] }
    return {
      number: n,
      original: mapping.text,
      offsets: mapping.offsets,
      content: render ? content : undefined,
      ocr: reader.notes.ocr?.[n] || '',
    }
  } finally {
    // For visible pages, canvas rendering owns cleanup after all consumers are done.
    if (!layer) sheet.cleanup()
  }
}

/** Two panes may read different pages of the very same PDF. Keep one worker per open PDF
 * and never retain PDFs that have left both panes. */
export class Readers {
  private pool = new Map<string, { uses: number; task: Promise<Reader>; abort: AbortController }>()
  constructor(readonly scope: string) {}
  take(file: string) {
    let entry = this.pool.get(file)
    if (!entry) {
      const abort = new AbortController()
      entry = { uses: 0, task: readDocument(this.scope, file, abort.signal), abort }
      this.pool.set(file, entry)
    }
    entry.uses++
    const taken = entry
    return {
      task: taken.task,
      release: () => {
        if (--taken.uses > 0) return
        this.pool.delete(file)
        taken.abort.abort()
      },
    }
  }
}
