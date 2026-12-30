import { openPdf, pageMapping } from '../../studio/pdf/pdf'
import { parsePages, asRanges } from '../../scan/ranges'
import { prepare } from './align'
import {
  MB,
  pause,
  type Source,
  type Sources,
  type FileLimit,
  type Step,
  type Job,
  type Edition,
  type Grid,
  type Leaf,
} from './model'
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

export function validate(file: File, cap: FileLimit) {
  if (!file.size || file.size > cap.single)
    throw Error('单份 PDF 需要有内容且不超过 ' + cap.single / MB + ' MB。')
}
export function pageRange(s: string, total: number, max: number) {
  if (!s.trim()) {
    if (total > max) throw Error('共 ' + total + ' 页。请指定范围，每次每份最多对照 ' + max + ' 页。')
    return Array.from({ length: total }, (_, n) => n + 1)
  }
  const r = parsePages(s, total, max)
  if (r.error || !r.pages.length) throw Error(r.error || '请指定实际页码。')
  return r.pages.sort((a, b) => a - b)
}

export async function draw(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const viewport = page.getViewport({ scale })
  if (
    !Number.isFinite(viewport.height + viewport.width) ||
    Math.min(viewport.width, viewport.height) <= 0 ||
    Math.max(viewport.width, viewport.height) > 2600
  )
    throw Error('本页画幅异常。')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  const task = page.render({ canvas, viewport, background: '#fff' })
  const stop = () => task.cancel()
  signal.addEventListener('abort', stop, { once: true })
  try {
    await task.promise
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
async function capture(canvas: HTMLCanvasElement): Promise<Grid> {
  const { width: w, height: h } = canvas
  const ctx = canvas.getContext('2d')!
  const data = ctx.getImageData(0, 0, w, h).data
  const digest = await crypto.subtle.digest('SHA-256', data)
  const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  const ink = new Uint8Array(24 * 24)
  let amount = 0
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++) {
      const x0 = Math.floor((x * w) / 24),
        x1 = Math.floor(((x + 1) * w) / 24)
      const y0 = Math.floor((y * h) / 24),
        y1 = Math.floor(((y + 1) * h) / 24)
      let sum = 0
      for (let j = y0; j < y1; j++)
        for (let p = (j * w + x0) * 4; p < (j * w + x1) * 4; p += 4)
          sum += 255 - Math.min(data[p], data[p + 1], data[p + 2])
      const value = Math.round(Math.sqrt((sum * 255) / Math.max(1, (x1 - x0) * (y1 - y0))))
      ink[y * 24 + x] = value
      amount += value
    }
  return { hash, ink, amount, w, h }
}

async function readPage(
  doc: Edition['doc'],
  n: number,
  canvas: HTMLCanvasElement,
  cap: FileLimit,
  signal: AbortSignal,
) {
  const result: Leaf = { n, w: 0, h: 0, rotate: 0, text: '', issues: [] }
  let page: PDFPageProxy
  try {
    page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    if (!Number.isFinite(base.width + base.height) || Math.min(base.width, base.height) <= 0) throw Error()
    result.w = base.width
    result.h = base.height
    result.rotate = base.rotation
  } catch {
    signal.throwIfAborted()
    result.issues.push('文字未读出', '画面未读出')
    return result
  }
  try {
    try {
      const content = await page.getTextContent()
      result.text = pageMapping(content, false).text
    } catch {
      result.issues.push('文字未读出')
    }
    signal.throwIfAborted()
    if (result.text.length > 80000) {
      result.text = ''
      result.issues.push('文字未读出', '每页上限 8 万字符')
    }
    try {
      await draw(page, canvas, cap.edge / Math.max(result.w, result.h), signal)
      result.image = await capture(canvas)
      if (!result.image.amount) result.issues.push('取样画面为空白，请查原件')
    } catch {
      signal.throwIfAborted()
      result.issues.push('画面未读出')
    }
    return result
  } finally {
    page.cleanup()
  }
}

export async function inspect(
  sources: Sources,
  cap: FileLimit,
  signal: AbortSignal,
  step: Step,
): Promise<Job> {
  const [l, r] = sources
  if (!l.file || !r.file) throw Error('请同时选择旧版和新版 PDF。')
  validate(l.file, cap)
  validate(r.file, cap)
  if (l.file.size + r.file.size > cap.bytes)
    throw Error('两份合计不能超过 ' + cap.bytes / MB + ' MB。请先用 PDF 组卷提取需要的页。')
  const jobs: ReturnType<typeof openPdf>[] = []
  const release = () => {
    for (const task of jobs.splice(0)) void task.destroy().catch(() => {})
  }
  signal.throwIfAborted()
  signal.addEventListener('abort', release, { once: true })
  const canvas = document.createElement('canvas')
  async function read(source: Source, label: string): Promise<Edition> {
    const file = source.file!
    step({ label: '打开' + label, current: 0, total: 0 })
    signal.throwIfAborted()
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      throw Error(label + '无法读取，请重新选择本机 PDF。')
    }
    signal.throwIfAborted()
    if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-'))
      throw Error(label + '不是可读取的 PDF。')
    const task = openPdf(bytes, undefined, true)
    jobs.push(task)
    let doc: Edition['doc']
    try {
      doc = await task.promise
    } catch (e) {
      signal.throwIfAborted()
      if (e instanceof Error && e.name === 'PasswordException')
        throw Error(label + '需要密码。请使用有权打开的无密码副本。')
      throw Error(label + '无法打开，请检查 PDF 是否完整。')
    }
    const count = doc.numPages
    let range: number[]
    try {
      range = pageRange(source.range, count, cap.pages)
    } catch (e) {
      throw Error(label + ' · ' + (e instanceof Error ? e.message : '范围无效。'))
    }
    if (!range.length) throw Error(label + '没有可对照的页。')
    const pages: Leaf[] = []
    let chars = 0
    for (const n of range) {
      step({ label: label + '第 ' + n + ' 页', current: pages.length, total: range.length })
      await pause(signal)
      const face = await readPage(doc, n, canvas, cap, signal)
      pages.push(face)
      chars += face.text.length
      if (chars > cap.chars) throw Error(label + '所选页面的文字较多，请缩小页码范围。')
    }
    if (pages.every((p) => !p.text && !p.image)) throw Error(label + '未能读出页面，请先核对这份 PDF。')
    return { name: file.name, size: file.size, count, range: asRanges(range), doc, pages }
  }
  try {
    const old = await read(l, '旧版')
    const next = await read(r, '新版')
    const data = await prepare(old.pages, next.pages, signal, step)
    signal.throwIfAborted()
    return { old, next, data, cap, release }
  } catch (e) {
    release()
    throw e
  } finally {
    signal.removeEventListener('abort', release)
    canvas.width = canvas.height = 1
  }
}
