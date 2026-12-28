import type { Work, Workbook } from '../studio/model'
import { compileCitations, reference } from '../studio/research/citations'
import { layoutOf, coverOf } from '../studio/documents/layout'
import { calculator, displayCell } from '../studio/sheets/formula'
import { address, parseAddress, widthOf } from '../studio/sheets/delimited'
import type { PdfBlock, PdfInput, SheetOptions } from './contracts'

function sheets(title: string, book: Workbook, options: SheetOptions): PdfInput {
  const selected = options.sheet ?? book.active
  const indices = selected === 'all' ? book.sheets.map((_, i) => i) : [selected]
  const expression = options.range?.trim()
  const [a, b, ...extra] = (expression ?? '').split(':').map((value) => value.trim())
  const begin = parseAddress(a)
  const end = parseAddress(b ?? a)
  if (expression && (!begin || !end || extra.length || begin[0] > end[0] || begin[1] > end[1]))
    throw new Error('请输入有效的单元格范围，例如 A1:F60。')
  const calculate = calculator(book)
  const blocks: PdfBlock[] = []
  const warnings: string[] = []
  let errors = 0,
    count = 0,
    widest = 0
  for (const i of indices) {
    const sheet = book.sheets[i]
    if (!sheet) throw new Error('未找到所选工作表。')
    const height = sheet.rows.length,
      width = widthOf(sheet.rows)
    if (!width || !height) {
      warnings.push('已跳过空工作表“' + sheet.name + '”。')
      continue
    }
    const [row, col] = begin ?? [0, 0]
    const until = end ? Math.min(end[0], height - 1) : height - 1
    const right = end ? Math.min(end[1], width - 1) : width - 1
    if (row > until || col > right) {
      if (selected !== 'all') throw new Error('指定区域超出当前工作表。')
      warnings.push('“' + sheet.name + '”不含所选区域，已跳过。')
      continue
    }
    if (end && (until !== end[0] || right !== end[1]))
      warnings.push('“' + sheet.name + '”仅导出所选范围内已有的行列。')
    count += (until - row + 1) * (right - col + 1)
    if (count > 60000) throw new Error('表格较大，请选择 60,000 格以内的范围分批导出。')
    widest = Math.max(widest, right - col + 1)
    const rows: string[][] = []
    for (let y = row; y <= until; y++) {
      const line: string[] = []
      for (let x = col; x <= right; x++) {
        const value = sheet.rows[y]?.[x] ?? ''
        if (value.startsWith('=') || sheet.percentFormats?.[address(y, x)]) {
          const result = calculate(y, x, i)
          if (result.error) errors++
          line.push(displayCell(sheet, y, x, result.value))
        } else line.push(value.startsWith("'") ? value.slice(1) : value)
      }
      rows.push(line)
    }
    if (blocks.length) blocks.push({ kind: 'pageBreak' })
    const name = sheet.name + ' · ' + address(row, col) + ':' + address(until, right)
    blocks.push(
      { kind: 'heading', level: 2, text: name },
      { kind: 'table', rows, sheet: true, label: sheet.name, repeatHeader: options.repeatHeader !== false },
    )
  }
  if (!blocks.length) throw new Error('没有可导出的表格内容。')
  if (errors) warnings.push(errors + ' 个公式无法计算，已显示错误标记。')
  return {
    kind: 'document',
    title,
    blocks,
    format: { points: 10, landscape: options.landscape ?? widest > 5, margins: 'compact' },
    warnings,
  }
}

export function inputForStudio(work: Work, options: SheetOptions = {}): PdfInput {
  const { title, content } = work
  switch (content.kind) {
    case 'document': {
      const layout = layoutOf(content)
      const refs = compileCitations(content.text, content.references, content.citationStyle)
      const warnings: string[] = []
      if (refs.unresolved.length)
        warnings.push('有 ' + refs.unresolved.length + ' 条未解析引文，已保留原始标记。')
      if (content.review?.threads.length) warnings.push('PDF 只导出当前正文，不含审阅批注和历史版本。')
      if (content.layout && layout.font !== '宋体')
        warnings.push('为保证跨设备检索，正文统一使用内嵌思源宋体系列字体。')
      return {
        kind: 'markdown',
        title,
        text: refs.markdown,
        figures: content.figures,
        warnings,
        format: {
          author: content.author,
          points: layout.points,
          margins: layout.margins,
          contents: layout.contents,
          cover: layout.cover ? coverOf(title, content) : undefined,
          indent: content.indent,
          lineSpacing: content.lineSpacing,
          pageNumbers: content.pageNumbers,
        },
      }
    }
    case 'slides':
      return { kind: 'slides', title, slides: content.slides, theme: content.theme }
    case 'sheet':
      return sheets(title, content, options)
    case 'research':
      return {
        kind: 'document',
        title,
        blocks: content.sources.map((source, i) => ({
          kind: 'paragraph',
          text: reference(source, content.style, i + 1),
        })),
      }
    case 'pdf':
      throw new Error('请直接导出原始 PDF，无需重复排版。')
  }
}
