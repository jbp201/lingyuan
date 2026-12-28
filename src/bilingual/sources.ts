import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { BilingualRequest } from './contract'
import { maxChars, type Origin } from './model'
import type { Section } from './passages'

export type Manuscript = {
  title: string
  sections: Section[]
  origin: Origin
  itemId?: string
  skipped: number[]
}
export type PDFSource = {
  title: string
  document: PDFDocumentProxy
  current: number
  itemId?: string
  ocr?: Record<number, string>
  close: () => void
}

export const accept = '.txt,.md,.markdown,.docx,.pdf,application/pdf'
const noText = '没有提取到正文。图片或扫描件请先在科研办公或随手扫描中识别文字并校对。'
const unsupported = '请选择 TXT、Markdown、DOCX 或 PDF。'

async function open(
  bytes: Uint8Array,
  title: string,
  signal: AbortSignal,
  current = 1,
  itemId?: string,
  ocr?: Record<number, string>,
): Promise<PDFSource> {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-'))
    throw new Error('未找到 PDF 文件头，请检查原件是否完整。')
  const { openPdf } = await import('../studio/pdf/pdf')
  const { PermissionFlag } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  signal.throwIfAborted()
  const job = openPdf(bytes)
  let disposed = false
  const close = () => {
    if (disposed) return
    disposed = true
    void job.destroy().catch(() => {})
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    const document = await job.promise.catch(() => {
      throw new Error('无法读取 PDF，请确认原件完整且无需输入打开密码。')
    })
    const permissions = await document.getPermissions()
    signal.throwIfAborted()
    if (permissions && !permissions.has(PermissionFlag.COPY))
      throw new Error('此 PDF 限制文字复制，请使用允许提取文字的版本。')
    const page = Math.max(1, Math.min(document.numPages, Math.trunc(current) || 1))
    return { title, document, current: page, itemId, ocr, close }
  } catch (error) {
    close()
    throw error
  } finally {
    signal.removeEventListener('abort', close)
  }
}

export async function sourceFor(
  request: BilingualRequest,
  scope: string,
  signal: AbortSignal,
): Promise<Manuscript | PDFSource> {
  const plain = (text: string, title: string, origin: Origin, itemId?: string): Manuscript => {
    if (!text.trim()) throw new Error(noText)
    if (text.length > maxChars) throw new Error('原文超过 18 万字符，请按章节分篇导入。')
    return { sections: [{ text }], title, origin, itemId, skipped: [] }
  }
  if ('text' in request) return plain(request.text, request.title ?? '', '粘贴文字')
  if ('itemId' in request) {
    const { loadWork, loadAttachment } = await import('../studio/library')
    const { itemId } = request
    signal.throwIfAborted()
    const { title, content } = await loadWork(itemId, scope)
    signal.throwIfAborted()
    // Use the actual body, never synthesized references, review threads or PDF annotations.
    if (content.kind === 'document') return plain(content.text, title, '办公文稿', itemId)
    if (content.kind !== 'pdf') throw new Error('请选择科研办公里的文稿或 PDF。')
    const bytes = await loadAttachment(itemId, scope)
    return open(bytes, title, signal, request.page ?? content.page, itemId, content.ocr)
  }
  const { file } = request
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  const word = /\.docx$/i.test(file.name)
  if (!pdf && !word && !/\.(txt|md|markdown)$/i.test(file.name)) throw new Error(unsupported)
  if (!file.size) throw new Error('这个文件是空的。')
  if (!pdf && !word && file.size > 2 * 1024 * 1024) throw new Error('文字文件过大，请分篇导入。')
  const { decodeText, readLocalFile, fileContent } = await import('../studio/ingest')
  signal.throwIfAborted()
  const input = await readLocalFile(file)
  signal.throwIfAborted()
  const title = file.name.replace(/\.[^.]+$/, '')
  if (pdf) return open(input.bytes, title, signal)
  if (!word) return plain(decodeText(input.bytes), title, '本机文稿')
  const content = await fileContent(input)
  if (content.kind !== 'document') throw new Error(unsupported)
  return plain(content.text, title, '本机文稿')
}

export async function extract(
  pdf: PDFSource,
  pages: number[],
  useOcr: boolean,
  signal: AbortSignal,
  advance: (current: number) => void,
): Promise<Manuscript> {
  const { pageText } = await import('../studio/pdf/pdf')
  const sections: Section[] = []
  const skipped: number[] = []
  let characters = 0
  for (const [index, page] of pages.entries()) {
    signal.throwIfAborted()
    advance(index + 1)
    const layer = await pageText(pdf.document, page).catch(() => '')
    signal.throwIfAborted()
    const hasLayer = !!layer.replace(/[\s\p{Cf}]/gu, '')
    const text = hasLayer ? layer.trim() : useOcr ? pdf.ocr?.[page]?.trim() : ''
    if (text) {
      characters += text.length
      if (characters > maxChars) throw new Error('选中页的原文超过 18 万字符，请减少页数后重试。')
      sections.push({ page, text, ocr: !hasLayer })
    } else skipped.push(page)
    const view = await pdf.document.getPage(page).catch(() => null)
    view?.cleanup()
  }
  if (!sections.length) throw new Error(noText)
  return { title: pdf.title, origin: 'PDF', itemId: pdf.itemId, sections, skipped }
}
