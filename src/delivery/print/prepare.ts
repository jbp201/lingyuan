import { PDFDocument } from 'pdf-lib'
import { exportPdf, type PdfBlock } from '../../pdf-export'
import { blocksFor } from '../../pdf-export/markdown'
import { fileContent } from '../../studio/ingest'
import { fileStem } from '../../studio/model'
import { splitTableRow } from '../../studio/sheets/delimited'

const empty = () => new Error('没有可排版的 PDF 正文，请提供文字或表格。')

/** Remove a single transport wrapper, keeping real code blocks literal. */
function sourceText(markdown: string, signal: AbortSignal) {
  if (typeof markdown !== 'string') throw empty()
  if (markdown.length > 900000) throw new Error('文稿过长，请按章节分批导出。')
  const source = markdown.replace(/\r\n?/g, '\n').trim()
  if (!source) throw empty()
  if (/^(?:%PDF-|data:application\/pdf[;,])/i.test(source) || source.includes('\0'))
    throw new Error('这里需要用于排版的正文。已有 PDF 请直接在科研办公中打开。')
  const wrapper = source.match(
    /^(`{3,}|~{3,})[ \t]*(?:md|markdown|txt|text|plaintext)[ \t]*\n([\s\S]*?)\n\1$/i,
  )
  const lines = (wrapper?.[2] ?? source).split('\n')
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    if (!(i % 128)) signal.throwIfAborted()
    const line = lines[i]
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && marker === line.trim()) fence = ''
      continue
    }
    if (marker) {
      fence = marker
      continue
    }
    // The ordinary renderer accepts a three-dash table separator. Markdown
    // from chat can also use one or two dashes; keep the actual cells intact.
    if (line.includes('|') && lines[i - 1]?.includes('|') && /^[\s|:-]+$/.test(line)) {
      const cells = splitTableRow(line)
      if (
        cells.length >= 2 &&
        cells.every((cell) => /^:?-+:?$/.test(cell)) &&
        cells.some((cell) => !/---/.test(cell)) &&
        cells.length === splitTableRow(lines[i - 1]).length
      )
        lines[i] = '|' + cells.map((cell) => cell.replace(/-+/, '---')).join('|') + '|'
    }
  }
  return lines.join('\n')
}

function meaningful(block: PdfBlock) {
  if ('text' in block) return !!block.text.replace(/[\s\p{Cc}\p{Cf}]/gu, '')
  if (block.kind === 'table') return block.rows.some((row) => row.some((cell) => !!cell.trim()))
  if (block.kind === 'math') return !!block.tex.trim()
  if (block.kind === 'list') return block.items.some((item) => !!item.trim())
  return block.kind === 'image'
}

function workTitle(raw: string) {
  return raw
    .replace(/[\p{Cc}\p{Cs}]/gu, ' ')
    .trim()
    .replace(/(?:\.pdf)+$/i, '')
    .trim()
}

function heading(text: string) {
  return text
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function preparePdf(requested: string, markdown: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const text = sourceText(markdown, signal)
  const notices = new Set<string>()
  const blocks = blocksFor(
    { kind: 'markdown', title: '', text },
    {
      check: () => signal.throwIfAborted(),
      step: async () => signal.throwIfAborted(),
      warn: (message) => notices.add(message),
    },
  )
  signal.throwIfAborted()
  if (!blocks.some(meaningful)) throw empty()
  const first = blocks[0]
  const authored = first.kind === 'heading' ? heading(first.text) : ''
  const title = workTitle(requested) || workTitle(authored) || '未命名文稿'
  // The caller's title doubles as the local filename. Preserve a separate
  // authored H1 when present, and avoid printing a repeated plain title.
  if (first.kind !== 'heading' || first.level !== 1) {
    const match =
      (first.kind === 'paragraph' || first.kind === 'heading') &&
      workTitle(heading(first.text)) === heading(title)
    const cover: PdfBlock = { kind: 'heading', text: title, level: 1 }
    if (match) blocks[0] = cover
    else blocks.unshift(cover)
  }
  const result = await exportPdf(
    {
      kind: 'document',
      title,
      blocks,
      warnings: [...notices],
      format: { pageNumbers: true },
    },
    { signal },
  )
  signal.throwIfAborted()
  const { bytes, pages, warnings } = result
  const content = await fileContent({ name: fileStem(title) + '.pdf', bytes })
  signal.throwIfAborted()
  if (content.kind !== 'pdf' || pages < 1) throw new Error('没有生成可打开的 PDF 页面。')
  // Check the actual saved page tree, not just the layout counter. No page
  // rasterisation, PDF.js worker or second copy in the library is required.
  const document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true })
  signal.throwIfAborted()
  if (document.getPageCount() !== pages) throw new Error('PDF 的实际页数与排版结果不一致，未保存。')
  return { title, bytes, content, pages, warnings }
}
