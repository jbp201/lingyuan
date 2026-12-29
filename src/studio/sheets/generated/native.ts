import type ExcelJS from 'exceljs'
import type { Workbook, Worksheet } from '../../model'
import { calculator, displayCell, portableFormula } from '../formula'
import { address, widthOf } from '../delimited'
import { cellFormat, defaultFormat, totalLine } from './types'
import { checkWorkbook, requireChecked } from './check'

export const sheetSubject = '灵元对话工作簿 v1'
/** The OOXML spelling of these functions includes a compatibility prefix.
 * Never edit quoted sheet names or user strings in the expression. */
export function excelNames(expression: string, toFile: boolean) {
  return expression.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?:[\p{L}_$][\p{L}\p{N}_.$]*)(?=\s*\()/gu,
    (part) => {
      if (part.startsWith('"') || part.startsWith("'")) return part
      const name = part.replace(/^_xlfn\./i, '')
      return /^(?:STDEV\.S|STDEV\.P|VAR\.S|CONCAT)$/i.test(name) ? (toFile ? '_xlfn.' : '') + name : part
    },
  )
}
type Evaluate = ReturnType<typeof calculator>
export function validateOutput(book: Workbook, calculate: Evaluate) {
  if (book.sheets.some((s) => s.generated))
    requireChecked(book, checkWorkbook(book, true, undefined, calculate))
}

/** Approximate the width of the *formatted* result, not the expression.
 * Chinese full-width characters, filter arrows and multi-line cells all
 * need more room than the raw scalar alone. */
function width(text: string) {
  let n = 0
  for (const ch of text) n += /[^\x00-\xff]/.test(ch) ? 2.18 : /[MW%#@]/.test(ch) ? 1.5 : 1.08
  return n
}
function renderedLines(text: string, size: number) {
  return text
    .split(/\r?\n/)
    .reduce((n, line) => n + Math.max(1, Math.ceil(width(line) / Math.max(1, size - 2.6))), 0)
}
function textColumn(sheet: Worksheet, x: number) {
  return sheet.generated?.columns[x]?.kind === 'text'
}

/** Only new generated sheets enter here. Keep every data row at its source
 * A1 address so sort ranges, formulas and cross-sheet links still line up. */
export function appendGenerated(
  excel: ExcelJS.Workbook,
  book: Workbook,
  index: number,
  calculate: Evaluate,
) {
  const input = book.sheets[index]
  const columns = widthOf(input.rows)
  const widths: number[] = Array.from({ length: columns }, (_, x) => {
    const kind = input.generated?.columns[x]?.kind
    if (kind === 'datetime') return 25
    if (kind === 'date') return 16
    if (kind && ['amount', 'usd', 'eur', 'cny', 'percent'].includes(kind)) return 16
    return textColumn(input, x) ? 15 : 12
  })
  const totals = new Set<number>()
  for (const [y, line] of input.rows.entries()) {
    if (y && totalLine(line)) totals.add(y)
    for (const [x, raw] of line.entries()) {
      if (!raw) continue
      const shown = displayCell(input, y, x, calculate(y, x, index).value)
      const used = shown.split(/\r?\n/).reduce((n, v) => Math.max(n, width(v)), 0)
      widths[x] = Math.max(widths[x], Math.min(48, Math.ceil(used + (y ? 3 : 6))))
    }
  }
  const frozenId = columns >= 6 && textColumn(input, 0)
  const landscape = widths.reduce((sum, x) => sum + x, 0) > 91
  const sheet = excel.addWorksheet(input.name, {
    views: [
      {
        state: 'frozen',
        ySplit: 1,
        ...(frozenId ? { xSplit: 1 } : {}),
        topLeftCell: frozenId ? 'B2' : 'A2',
        showGridLines: true,
      },
    ],
    pageSetup: {
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      orientation: landscape ? 'landscape' : 'portrait',
    },
  })
  // ExcelJS does not escape apostrophes in generated Print_Titles names.
  // Do not create a malformed (or reinterpreted) defined-name expression.
  if (!input.name.includes("'")) {
    sheet.pageSetup.printTitlesRow = '1:1'
    if (frozenId) sheet.pageSetup.printTitlesColumn = 'A:A'
  }
  let last = input.rows.length - 1
  while (last > 0 && (totals.has(last) || !input.rows[last].some((v) => v.trim()))) last--
  if (columns > 0 && last > 0 && ![...totals].some((y) => y < last)) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: last + 1, column: columns } }
  }
  widths.forEach((n, x) => {
    const column = sheet.getColumn(x + 1)
    column.width = n
    const setting = input.generated?.columns[x]
    const format = setting && defaultFormat(setting)
    // Keep the format on future entries and on an initially blank IF result.
    // A column default does not materialise empty values in reserved cells.
    if (format) column.numFmt = format
  })
  for (const [y, line] of input.rows.entries()) {
    const row = sheet.getRow(y + 1),
      header = y === 0,
      total = totals.has(y)
    let height = header ? 30 : total ? 25 : 21
    for (let x = 0; x < columns; x++) {
      const raw = line[x] ?? ''
      if (!raw && !total && !header) continue
      const cell = row.getCell(x + 1)
      const result = calculate(y, x, index)
      const formula = raw.startsWith('=') ? portableFormula(raw, book, true) : undefined
      if (result.error || (raw.startsWith('=') && !formula))
        throw Error(input.name + '!' + address(y, x) + ' 的公式还未核验，暂未导出。')
      if (formula) {
        cell.value = { formula: excelNames(formula, true), result: result.value ?? 0 }
      } else if (raw) cell.value = result.value
      const numeric = typeof result.value === 'number'
      if (typeof result.value === 'number') cell.numFmt = cellFormat(input, y, x, result.value)
      else if (!formula && typeof result.value === 'string') cell.numFmt = '@'
      const shown = displayCell(input, y, x, result.value)
      const lineCount = renderedLines(shown, widths[x] - (header ? 3 : 0))
      height = Math.max(height, Math.min(409, Math.ceil(lineCount * 16 + 7)))
      const kind = input.generated?.columns[x]?.kind
      const metric = !!kind && !['plain', 'text'].includes(kind)
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          header || typeof result.value === 'boolean'
            ? 'center'
            : numeric || (metric && formula)
              ? 'right'
              : 'left',
        wrapText: !numeric,
      }
      cell.font = {
        name: 'Microsoft YaHei',
        size: 10,
        bold: header || total,
        color: {
          argb: header || total ? 'FF0A4947' : formula ? 'FF134B54' : numeric ? 'FF184B81' : 'FF24333E',
        },
      }
      if (header || total) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: header ? 'FFE4F2F0' : 'FFE5EFF5' },
        }
        cell.border = header
          ? { bottom: { style: 'thin', color: { argb: 'FF5B918D' } } }
          : { top: { style: 'thin', color: { argb: 'FF6F979C' } } }
      }
    }
    row.height = height
  }
}
