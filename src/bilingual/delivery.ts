import { delimited } from '../studio/sheets/delimited'
import {
  positionOf,
  sourceLabel,
  sourceOf,
  statusOf,
  targetLabel,
  targetOf,
  type Reading,
  type Term,
} from './model'

export const csvMime = 'text/csv;charset=utf-8'
export function csv(rows: string[][]) {
  // Use the workbench's spreadsheet-safe encoding, including for model and glossary values.
  return new TextEncoder().encode('\uFEFF' + delimited(rows, ',', true))
}
export function glossaryCsv(terms: Term[]) {
  return csv([['英文', '中文'], ...terms.map((term) => [term.en, term.zh])])
}

export type Format = 'document' | 'sheet' | 'translation'
export function output(book: Reading, indices: number[], format: Format, notes: boolean) {
  const paired = format !== 'translation'
  const suffix = paired ? '双语对照' : '译文'
  const title = book.title + ' · ' + suffix
  const stem =
    [...book.title.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_')].slice(0, 41).join('') + ' · ' + suffix
  const original = sourceLabel(book.direction)
  const target = targetLabel(book.direction)
  if (format === 'sheet') {
    const cells = [['原文位置', original, target, '校对状态', ...(notes ? ['个人笔记'] : [])]]
    for (const i of indices) {
      const row = book.rows[i]
      cells.push([
        positionOf(row, i),
        sourceOf(row),
        targetOf(row),
        statusOf(row),
        ...(notes ? [row.note ?? ''] : []),
      ])
    }
    return { kind: 'sheet' as const, title, name: stem + '.csv', bytes: csv(cells), mime: csvMime }
  }
  const blocks = indices.map((i) => {
    const row = book.rows[i]
    const lines = [positionOf(row, i)]
    if (paired) lines.push(original, sourceOf(row), target)
    lines.push(targetOf(row).trim() || '〔待译〕')
    if (notes && row.note?.trim()) lines.push('个人笔记', row.note.trim())
    return lines.join('\n\n')
  })
  const text = blocks.join('\n\n')
  const bytes = new TextEncoder().encode(`${title}\n\n${text}\n`)
  return {
    kind: 'document' as const,
    title,
    text,
    bytes,
    name: stem + '.txt',
    mime: 'text/plain;charset=utf-8',
  }
}
