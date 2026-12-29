import { PermissionFlag } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadAttachment } from '../../library'
import { readLocalFile } from '../../ingest'
import { openPdf } from '../../pdf/pdf'
import { original, readPage, stampOf, type Page, type Reader } from '../../reading/documents'
import type { PdfNotes } from '../../model'
import type { Anchor, Link } from './model'

export interface Requested {
  title: string
  page: number
  id: string
  file?: File
}
export type Article = Reader & { copy: boolean }
export interface Hit {
  number: number
  layer: Anchor['layer']
  at: number
  text: string
  before: string
  after: string
}

export async function openArticle(
  scope: string,
  request: Requested,
  signal: AbortSignal,
): Promise<Article> {
  signal.throwIfAborted()
  const { file, id, title } = request
  const notes: PdfNotes = file
    ? { kind: 'pdf', filename: file.name, page: 1, notes: {}, bookmarks: [] }
    : (await original(scope, id, signal)).notes
  const bytes = file ? (await readLocalFile(file)).bytes : await loadAttachment(id, scope)
  signal.throwIfAborted()
  const stamp = await stampOf(bytes)
  signal.throwIfAborted()
  const job = openPdf(bytes, undefined, true)
  let closing: Promise<void> | undefined
  const close = () => {
    signal.removeEventListener('abort', close)
    return (closing ??= job.destroy().catch(() => {}))
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    const pdf = await job.promise
    const permissions = await pdf.getPermissions()
    signal.throwIfAborted()
    return {
      pdf,
      stamp,
      copy: !permissions || permissions.has(PermissionFlag.COPY),
      id,
      title,
      notes,
      close,
    }
  } catch (e) {
    await close()
    signal.throwIfAborted()
    throw new Error('原件不可读或需要密码。请选择本机可打开的 PDF。')
  }
}
export function readSheet(reader: Article, n: number, signal: AbortSignal) {
  return reader.copy
    ? readPage(reader, n, signal, true)
    : Promise.resolve<Page>({ number: n, original: '', ocr: '', offsets: [] })
}
export const contentOf = (page: Page, layer: Anchor['layer']) =>
  layer === 'pdf' ? page.original : page.ocr
export function excerptAt(page: Page, layer: Anchor['layer'], at: number, length: number): Hit {
  const body = contentOf(page, layer)
  if (
    !Number.isSafeInteger(at) ||
    !Number.isSafeInteger(length) ||
    at < 0 ||
    length < 1 ||
    at + length > body.length
  )
    throw new Error('文字位置与本页不符。')
  return {
    layer,
    number: page.number,
    at,
    text: body.slice(at, at + length),
    before: body.slice(Math.max(0, at - 45), at),
    after: body.slice(at + length, at + length + 45),
  }
}
export async function recover(reader: Article, page: Page, link?: Link) {
  const a = link?.anchor
  if (!a || link.id !== reader.id || page.number !== link.page) return
  if (
    !reader.copy ||
    link.stamp !== reader.stamp ||
    a.fileStamp !== reader.stamp ||
    (await stampOf(contentOf(page, a.layer))) !== a.pageStamp
  )
    throw new Error('文件或本页文字已变更，不再标注旧位置。请重新确认。')
  return excerptAt(page, a.layer, a.offset, a.length)
}
export async function anchorFor(reader: Article, page: Page, hit: Hit): Promise<Anchor> {
  const body = contentOf(page, hit.layer)
  if (
    !reader.copy ||
    hit.number !== page.number ||
    !hit.text.trim() ||
    hit.text.length > 6000 ||
    body.slice(hit.at, hit.at + hit.text.length) !== hit.text
  )
    throw new Error('请选取本页连续、非空且不超过 6,000 字符的原文。')
  return {
    offset: hit.at,
    length: hit.text.length,
    layer: hit.layer,
    fileStamp: reader.stamp,
    pageStamp: await stampOf(body),
  }
}

export async function locate(
  reader: Article,
  current: Page,
  query: string,
  all: boolean,
  signal: AbortSignal,
  step: (label: string) => void,
) {
  const words = query.trim().split(/\s+/).filter(Boolean)
  if (!reader.copy || !words.length || query.length > 120) throw new Error('请输入 1 至 120 个字符。')
  const term = new RegExp(
    words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'),
    'giu',
  )
  const hits: Hit[] = []
  let unreadable = 0,
    empty = 0
  const start = all ? 1 : current.number,
    last = all ? reader.pdf.numPages : current.number
  for (let n = start; n <= last; n++) {
    signal.throwIfAborted()
    if ((n - start) % 4 === 0) {
      step('查找第 ' + n + ' / ' + reader.pdf.numPages + ' 页')
      await new Promise<void>((done) => setTimeout(done, 0))
    }
    let page: Page
    try {
      page = n === current.number ? current : await readPage(reader, n, signal)
    } catch {
      signal.throwIfAborted()
      unreadable++
      continue
    }
    const layer = page.original.trim() ? 'pdf' : 'ocr'
    const body = contentOf(page, layer)
    if (!body.trim()) empty++
    for (const match of body.matchAll(term)) {
      if (hits.length >= 120) return { hits, limited: true, empty, unreadable }
      if (match[0].length > 6000) continue
      hits.push(excerptAt(page, layer, match.index, match[0].length))
    }
  }
  return { hits, limited: false, empty, unreadable }
}
