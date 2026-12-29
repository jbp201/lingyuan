import type { StudioFile, StudioKind, StudioRequest } from './contract'
import { blankPaper, withoutFence, type StudioContent } from './model'
import { workbookFromText, readDelimited } from './sheets/delimited'
import { deckFromText } from './slides/outline'
import { parseSources } from './research/exchange'

export const fileAccept =
  '.docx,.md,.markdown,.txt,.csv,.tsv,.xlsx,.pptx,.pdf,.bib,.bibtex,.ris,.json,.lywork'
export const fileLimit = 50 * 1024 * 1024
export const mimeTypes = {
  md: 'text/markdown;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  pdf: 'application/pdf',
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  zip: 'application/zip',
  lywork: 'application/zip',
  bib: 'application/x-bibtex',
  ris: 'application/x-research-info-systems',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
export type FileFormat = keyof typeof mimeTypes

export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

export function kindFromName(name: string): StudioKind {
  const ext = name.split('.').pop()?.toLowerCase()
  if (['bib', 'bibtex', 'ris', 'json'].includes(ext ?? '')) return 'research'
  if (['xlsx', 'csv', 'tsv'].includes(ext ?? '')) return 'sheet'
  if (ext === 'pptx') return 'slides'
  if (ext === 'pdf') return 'pdf'
  if (['md', 'markdown', 'txt', 'docx'].includes(ext ?? '')) return 'document'
  throw new Error(
    '文件格式不受支持。请选择 DOCX、Markdown、TXT、XLSX、CSV、TSV、PPTX、PDF、BibTeX、RIS 或 CSL JSON。',
  )
}

export function exactBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer
}

export function checkZip(bytes: Uint8Array): void {
  // Read the central directory before handing the package to the Office decoders.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const invalid = () => new Error('文档包损坏、已加密或格式不匹配。请先另存为未加密的 Office 文件。')
  let end = bytes.byteLength - 22
  const limit = Math.max(0, end - 65535)
  while (end >= limit && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < limit) throw invalid()
  const files = view.getUint16(end + 10, true)
  let pointer = view.getUint32(end + 16, true)
  let expanded = 0
  if (files > 5000) throw new Error('文档包内文件过多，请拆分后再打开。')
  for (let i = 0; i < files; i++) {
    if (
      pointer + 46 > end ||
      view.getUint32(pointer, true) !== 0x02014b50 ||
      view.getUint16(pointer + 8, true) & 1
    )
      throw invalid()
    expanded += view.getUint32(pointer + 24, true)
    if (expanded > 128 * 1024 * 1024) throw new Error('文档展开后超过 128 MB，请压缩图片或分拆文档。')
    pointer +=
      46 +
      view.getUint16(pointer + 28, true) +
      view.getUint16(pointer + 30, true) +
      view.getUint16(pointer + 32, true)
  }
}

export async function fileContent(file: StudioFile): Promise<StudioContent> {
  const { name, bytes } = file
  if (bytes.byteLength > fileLimit) throw new Error('单个文件不能超过 50 MB。')
  const kind = kindFromName(name)
  if (kind === 'pdf') {
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-'))
      throw new Error('没有找到 PDF 文件头，请检查原件。')
    return { kind, filename: name, page: 1, bookmarks: [], notes: {} }
  }
  if (/\.(docx|xlsx|pptx)$/i.test(name)) {
    checkZip(bytes)
    if (kind === 'document') return (await import('./documents/docx-import')).readWord(bytes)
    if (kind === 'slides') return (await import('./slides/pptx-import')).readDeck(bytes)
    return (await import('./sheets/excel')).readWorkbook(bytes)
  }
  const text = decodeText(bytes)
  if (kind === 'research') return { kind, style: 'gb', sources: parseSources(text) }
  if (kind === 'sheet')
    return {
      kind,
      active: 0,
      sheets: [{ name: '工作表 1', rows: readDelimited(text, /\.tsv$/i.test(name) ? '\t' : undefined) }],
    }
  if (/\.m(?:d|arkdown)$/i.test(name) && text.includes('](data:image/')) {
    const { embeddedFigures } = await import('./media')
    return { ...blankPaper(), ...(await embeddedFigures(text)) }
  }
  return blankPaper(text)
}

export async function requestContent(request: StudioRequest): Promise<StudioContent> {
  if (request.file) return fileContent(request.file)
  const text = request.text ?? ''
  switch (request.kind) {
    case 'sheet':
      return workbookFromText(text)
    case 'slides':
      return deckFromText(text, request.title)
    case 'research':
      return { kind: 'research', sources: parseSources(text), style: 'gb' }
    case 'pdf':
      throw new Error('打开 PDF 需要选择 PDF 文件。')
    case 'document':
      return blankPaper(withoutFence(text))
  }
}

export async function readLocalFile(file: File): Promise<StudioFile> {
  if (file.size > fileLimit) throw new Error('单个文件不能超过 50 MB。')
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
}
