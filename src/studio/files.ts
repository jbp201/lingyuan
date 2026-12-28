import type { StudioKind, StudioProps } from './contract'
import type { Work } from './model'
import { blankPaper, fileStem } from './model'
import { mimeTypes, exactBuffer, type FileFormat } from './ingest'
import { loadAttachment, contentText } from './library'
import { compileCitations } from './research/citations'
import { notebookText } from './pdf/notebook'
import { asCsl } from './research/csl'
import { asBibTex, asRis } from './research/exchange'
import { calculator, displayCell } from './sheets/formula'
import { delimited } from './sheets/delimited'

export const exportsFor: Record<StudioKind, FileFormat[]> = {
  document: ['docx', 'zip', 'md', 'txt'],
  sheet: ['xlsx', 'csv'],
  slides: ['pptx', 'md'],
  research: ['bib', 'ris', 'json', 'txt'],
  pdf: ['pdf', 'md', 'docx'],
}

export const formatNames: Partial<Record<FileFormat, string>> = {
  docx: 'Word 文档',
  zip: 'LaTeX 源项目',
  xlsx: 'Excel 工作簿',
  pptx: 'PowerPoint 演示',
  lywork: '灵元作品包',
  md: 'Markdown',
  csv: '当前表结果 CSV',
  bib: 'BibTeX 题录',
  ris: 'RIS 题录',
  json: 'CSL JSON 题录',
  txt: '纯文本',
  pdf: 'PDF 原件',
}

export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

export async function saveBytes(
  save: StudioProps['saveFile'],
  title: string,
  format: FileFormat,
  data: Uint8Array | string,
) {
  const name = fileStem(title) + '.' + format
  const bytes = typeof data === 'string' ? bytesOf(data) : data
  const mime = mimeTypes[format]
  if (save) return save(name, mime, bytes)
  const href = URL.createObjectURL(new Blob([exactBuffer(bytes)], { type: mime }))
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 10000)
}

export async function renderFile(work: Work, format: FileFormat, scope: string): Promise<Uint8Array> {
  const { content, title } = work
  if (format === 'zip' && content.kind === 'document')
    return (await import('./documents/latex')).prepareLatex(title, content).bytes
  if (format === 'docx' && content.kind === 'document')
    return (await import('./documents/docx-export')).writeWord(title, content)
  if (format === 'xlsx' && content.kind === 'sheet')
    return (await import('./sheets/excel')).writeWorkbook(content)
  if (format === 'pptx' && content.kind === 'slides')
    return (await import('./slides/pptx-export')).writeDeck(title, content)
  if (format === 'docx' && content.kind === 'pdf') {
    const figures = Object.fromEntries(
      (content.marks || []).flatMap((mark) => (mark.crop ? [['lyfig-' + mark.id, mark.crop]] : [])),
    )
    const text = notebookText(content, undefined, true)
    if (!text) throw new Error('尚未添加笔记或批注。')
    return (await import('./documents/docx-export')).writeWord(title + ' · 阅读笔记', {
      ...blankPaper(text),
      figures,
    })
  }
  if (format === 'pdf' && content.kind === 'pdf') return loadAttachment(work.id, scope)
  if (format === 'csv' && content.kind === 'sheet') {
    const evaluate = calculator(content)
    const sheet = content.sheets[content.active]
    const rows = sheet.rows.map((line, y) =>
      line.map((_, x) => displayCell(sheet, y, x, evaluate(y, x).value)),
    )
    return bytesOf('\uFEFF' + delimited(rows, ',', true))
  }
  if (format === 'bib' || format === 'ris' || format === 'json') {
    const entries =
      content.kind === 'research'
        ? content.sources
        : content.kind === 'document'
          ? compileCitations(content.text, content.references, content.citationStyle).ordered
          : []
    if (!entries.length) throw new Error('没有可导出的题录。')
    return bytesOf(
      format === 'bib' ? asBibTex(entries) : format === 'ris' ? asRis(entries) : asCsl(entries),
    )
  }
  const text = contentText(content)
  if (content.kind === 'pdf' && !text) throw new Error('尚未添加笔记或批注。')
  if (format === 'md' && content.kind === 'document') {
    return bytesOf(
      text.replace(/!\[([^\]]*)\]\((lyfig-[\w-]+)\)/g, (raw, caption, key) => {
        const url = content.figures?.[key]?.data
        return url ? '![' + caption + '](' + url + ')' : raw
      }),
    )
  }
  if (format === 'txt' && content.kind === 'document') {
    return bytesOf(
      text
        .replace(/^#{1,6} +/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)'),
    )
  }
  return bytesOf(text)
}
