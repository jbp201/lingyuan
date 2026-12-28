import { zipSync } from 'fflate'
import {
  degrees,
  EncryptedPDFError,
  ParseSpeeds,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  type PDFPage,
} from 'pdf-lib'
import {
  MB,
  maxFile,
  maxSources,
  partName,
  type Inspection,
  type Limits,
  type Sheet,
  type Source,
} from './pages'

export type ReadTask = { kind: 'read'; files: File[]; room: Limits }
export type WriteTask = { kind: 'write'; sources: Source[]; parts: Sheet[][]; stem: string; limit: number }
export type Progress = { current: number; total: number; title: string }
export type Step = (progress: Progress) => void
export type ReadResult = { added: { file: File; info: Inspection }[]; errors: string[] }

class PdfProblem extends Error {}
const name = PDFName.of
const signed = '检测到签名、签名域或权限限制。组卷无法保留数字签名，请保留原件并改用普通 PDF。'
const form = '暂不支持交互表单。请先用原应用生成内容已固定的普通 PDF，并核对填写结果。'
const encrypted = '不支持加密 PDF。请使用有权处理的未加密原件。'
const damaged = '无法读取 PDF，请检查原件是否完整、未加密且格式正确。'
const describe = (error: unknown) =>
  error instanceof PdfProblem
    ? error.message
    : error instanceof EncryptedPDFError || (error instanceof Error && /is encrypted/i.test(error.message))
      ? encrypted
      : damaged

function inspect(doc: PDFDocument, available: number): Inspection {
  if (doc.isEncrypted || doc.context.trailerInfo.Encrypt) throw new PdfProblem(encrypted)
  const acro = doc.catalog.lookupMaybe(name('AcroForm'), PDFDict)
  if (doc.catalog.has(name('Perms')) || acro?.lookupMaybe(name('SigFlags'), PDFNumber)?.asNumber())
    throw new PdfProblem(signed)
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (
      obj instanceof PDFDict &&
      (obj.get(name('FT')) === name('Sig') ||
        obj.get(name('Type')) === name('Sig') ||
        (obj.has(name('ByteRange')) && obj.has(name('Contents'))))
    )
      throw new PdfProblem(signed)
  }
  if (acro?.has(name('XFA')) || acro?.lookupMaybe(name('Fields'), PDFArray)?.size())
    throw new PdfProblem(form)
  const count = doc.getPageCount()
  if (!count) throw new PdfProblem('文件没有可用页面。')
  if (count > available)
    throw new PdfProblem(`原件有 ${count} 页，剩余容量为 ${available} 页，请分批组卷。`)
  const marked: number[] = []
  for (const [i, page] of doc.getPages().entries()) {
    const { width, height } = page.getSize()
    const rotation = page.getRotation().angle
    if (!(width > 0 && height > 0 && Number.isFinite(width + height)) || rotation % 90 !== 0)
      throw new PdfProblem(`第 ${i + 1} 页的尺寸或方向无效。`)
    const annotations = page.node.Annots()
    if (!annotations?.size()) continue
    let visible = false
    for (let j = 0; j < annotations.size(); j++) {
      const item = annotations.lookup(j, PDFDict)
      const subtype = item.lookup(name('Subtype'))
      if (subtype === name('Widget')) throw new PdfProblem(form)
      if (subtype === name('Redact'))
        throw new PdfProblem(
          `第 ${i + 1} 页含待生效的涂销标记，遮盖下的内容可能露出。请先在原应用完成涂销并核对。`,
        )
      if (subtype !== name('Link') || item.has(name('AP'))) visible = true
    }
    if (visible) marked.push(i + 1)
  }
  return { count, marked, layers: doc.catalog.has(name('OCProperties')) }
}

async function load(file: File, available = Infinity) {
  if (!file.size || file.size > maxFile) throw new PdfProblem('单份文件不能为空且不能超过 50 MB。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-'))
    throw new PdfProblem('未找到 PDF 文件头。请添加 PDF 原件。')
  const doc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
    parseSpeed: ParseSpeeds.Fastest,
  })
  return { doc, info: inspect(doc, available) }
}

export async function read(task: ReadTask, step: Step): Promise<ReadResult> {
  const { room, files } = task
  const added: ReadResult['added'] = []
  const errors: string[] = []
  let bytes = room.bytes,
    pages = room.pages
  for (const [i, file] of files.entries()) {
    if (added.length >= room.sources) {
      errors.push(`一个组卷最多 ${maxSources} 份文件，已略过最后 ${files.length - i} 份。`)
      break
    }
    step({ current: i + 1, total: files.length, title: `正在检查 ${file.name}` })
    try {
      if (file.size > bytes) throw new PdfProblem('文件总大小超过本次容量，请分批组卷。')
      const { info } = await load(file, pages)
      bytes -= file.size
      pages -= info.count
      added.push({ file, info })
    } catch (error) {
      errors.push(`${file.name} · ${describe(error)}`)
    }
  }
  return { added, errors }
}

// Drop annotations before copyPages. A link destination can pull in another page and its resources.
// Retain inherited geometry, page text, fonts, images, vector drawing and transparency groups.
// Page copying does not sanitize resources or remove hidden content in the page's own streams.
const pageKeys = new Set(
  [
    'Type',
    'Parent',
    'Resources',
    'Contents',
    'MediaBox',
    'CropBox',
    'TrimBox',
    'ArtBox',
    'BleedBox',
    'Rotate',
    'UserUnit',
    'Group',
  ].map(name),
)

function sourceReader(sources: Source[]) {
  // A single source stays warm for splitting the same file into many outputs.
  let cached: { source: Source; doc: PDFDocument } | undefined
  return async (id: string) => {
    if (cached?.source.id === id) return cached.doc
    cached = undefined
    const source = sources.find((s) => s.id === id)!
    try {
      const { doc, info } = await load(source.file)
      if (
        info.count !== source.count ||
        info.layers !== source.layers ||
        String(info.marked) !== String(source.marked)
      )
        throw new PdfProblem('原件已改变，请重新添加后再试。')
      for (const { node } of doc.getPages()) {
        for (const key of node.keys()) if (!pageKeys.has(key)) node.delete(key)
      }
      cached = { source, doc }
      return doc
    } catch (error) {
      throw new PdfProblem(`${source.file.name} · ${describe(error)}`)
    }
  }
}

async function compose(pages: Sheet[], get: ReturnType<typeof sourceReader>) {
  const output = await PDFDocument.create({ updateMetadata: false })
  const copies = new Map<string, PDFPage>()
  for (const id of new Set(pages.map((p) => p.source))) {
    const batch = pages.filter((p) => p.source === id)
    // One copy per source per part lets pdf-lib share fonts and other resources.
    const copied = await output.copyPages(
      await get(id),
      batch.map((p) => p.n - 1),
    )
    batch.forEach((p, i) => copies.set(p.id, copied[i]))
  }
  for (const p of pages) {
    const page = copies.get(p.id)!
    if (p.turn) page.setRotation(degrees((((page.getRotation().angle + p.turn) % 360) + 360) % 360))
    output.addPage(page)
  }
  return output.save({ addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Infinity })
}

export async function write(task: WriteTask, step: Step) {
  const { parts, sources, stem, limit } = task
  const archive: Record<string, Uint8Array> = Object.create(null)
  const get = sourceReader(sources)
  const single = parts.length === 1
  const tooBig = () => new PdfProblem(`输出超过 ${limit / MB} MB，请分批提取，或减少拆分份数。`)
  let total = 0
  for (const [i, pages] of parts.entries()) {
    step({
      current: i + 1,
      total: parts.length,
      title: single ? `正在组卷 · ${pages.length} 页` : '正在拆分 PDF',
    })
    const bytes = await compose(pages, get)
    total += bytes.byteLength
    if (total > limit) throw tooBig()
    if (single) return bytes
    archive[partName(stem, i)] = bytes
  }
  step({ current: parts.length, total: parts.length, title: '正在生成 ZIP' })
  const bytes = zipSync(archive, { level: 0 })
  if (bytes.length > limit) throw tooBig()
  return bytes
}

export const outputProblem = (error: unknown) =>
  error instanceof PdfProblem
    ? error.message
    : '无法生成这份组卷。请检查原件能否正常打开，或减少一次处理的页数后重试。'
