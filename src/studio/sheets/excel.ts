import ExcelJS from 'exceljs'
import type { Workbook, Worksheet } from '../model'
import type { PivotLayout } from './pivot-model'
import { exactBuffer } from '../ingest'
import { calculator, portableFormula, rawAtom } from './formula'
import { address, checkDimensions, sheetName, widthOf } from './delimited'
import { isPercentFormat, percentLiteral } from './percent'
import { assembleWorkbook, preservePercentEscapes, spreadsheetNamespaceCopy } from './xlsx-xml'
import { appendGenerated, excelNames, sheetSubject, validateOutput } from './generated/native'
import { formatGenerated } from './generated/compose'

function literalCell(value: string) {
  return value.startsWith('=') || value.startsWith("'") ? "'" + value : value
}

function importedValue(cell: ExcelJS.Cell, percent: boolean, generated = false): string {
  const value = cell.value
  if (cell.isMerged && cell.master.address !== cell.address) return ''
  if (cell.formula) return '=' + cell.formula
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return literalCell(value)
  if (value instanceof Date) {
    // ExcelJS decodes all dates against 1899-12-30. Before Excel's fictitious
    // leap day, serials 1 through 59 in our own exports need a one-day offset.
    const day =
      generated && value.getTime() >= Date.UTC(1899, 11, 31) && value.getTime() < Date.UTC(1900, 1, 28)
        ? new Date(value.getTime() + 86400000)
        : value
    return day
      .toISOString()
      .replace(/T00:00:00\.000Z$/, '')
      .replace('T', ' ')
      .replace(/\.000Z$/, '')
  }
  if (typeof value === 'number' && percent) return percentLiteral(value)
  if (typeof value === 'object') {
    if ('richText' in value) return literalCell(value.richText.map((r) => r.text).join(''))
    if ('text' in value) return literalCell(value.text)
    if ('error' in value) return value.error
  }
  return String(value)
}

async function openWorkbook(bytes: Uint8Array) {
  const excel = new ExcelJS.Workbook()
  await excel.xlsx.load(exactBuffer(bytes))
  return excel
}

/** Temporary append imports only. Keep the original physical indices so a
 * hidden row cannot shift the provenance of the next visible record. */
export interface StackSheetHints {
  hiddenRows: Set<number>
  hiddenColumns: Set<number>
  longNumbers: Set<string>
}
export interface StackImport {
  hiddenSheets: number
  sheets: Map<number, StackSheetHints>
}

/** A temporary comparison may request simple fixed-width number labels.
 * Keep those outside Workbook so normal imports and arithmetic stay numeric. */
export async function readWorkbook(
  bytes: Uint8Array,
  integerWidths?: Map<number, Record<string, number>>,
  stack?: StackImport,
): Promise<Workbook> {
  const input = preservePercentEscapes(bytes)
  const excel = await openWorkbook(input).catch(async (error: unknown) => {
    const copy = spreadsheetNamespaceCopy(input)
    if (!copy) throw error
    return openWorkbook(copy)
  })
  if (excel.worksheets.length > 48) throw new Error('工作表超过 48 张，请拆分后导入。')
  const sheets: Worksheet[] = []
  const own = excel.creator === '灵元' && excel.subject === sheetSubject
  let total = 0
  for (const source of excel.worksheets) {
    if (source.state === 'veryHidden' || source.state === 'hidden') {
      if (stack) stack.hiddenSheets++
      continue
    }
    checkDimensions(source.rowCount, source.columnCount, total)
    const sheet: Worksheet = { name: sheetName(source.name, sheets), rows: [] }
    const widths: Record<string, number> | undefined = integerWidths ? {} : undefined
    const hints: StackSheetHints | undefined = stack
      ? {
          hiddenRows: new Set(),
          hiddenColumns: new Set(
            (source.columns ?? []).flatMap((c, x) => (c?.hidden || c?.width === 0 ? [x] : [])),
          ),
          longNumbers: new Set(),
        }
      : undefined
    const { rows } = sheet
    source.eachRow((row, at) => {
      while (rows.length < at) rows.push([])
      if (hints && (row.hidden || row.height === 0)) {
        hints.hiddenRows.add(at - 1)
        return
      }
      const line = rows[at - 1]
      row.eachCell((cell, column) => {
        if (hints?.hiddenColumns.has(column - 1)) return
        checkDimensions(at, column, total + column)
        while (line.length < column - 1) line.push('')
        const format = cell.numFmt
        const percent = isPercentFormat(format)
        const original = importedValue(cell, percent, own)
        line[column - 1] = !stack && own && cell.formula ? excelNames(original, false) : original
        if ((hints || (format === '@' && !own)) && !cell.formula) {
          const value = cell.value
          // In ordinary imports only trust an explicit Excel text format
          // on an actual string, never on a number, cached value or formula.
          // Generated sheets retain their separate typed-column contract.
          if (
            original &&
            !original.startsWith("'") &&
            (typeof value === 'string' ||
              (value && typeof value === 'object' && ('richText' in value || 'text' in value))) &&
            rawAtom(original) !== original
          )
            line[column - 1] = "'" + original
          if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) >= 1e15)
            hints?.longNumbers.add(address(at - 1, column - 1))
        }
        if (
          widths &&
          typeof format === 'string' &&
          /^0{2,32}$/.test(format) &&
          (typeof cell.value === 'number' || cell.formula)
        )
          widths[address(at - 1, column - 1)] = format.length
        if (percent && line[column - 1]) {
          sheet.percentFormats ??= {}
          sheet.percentFormats[address(at - 1, column - 1)] = format
        }
      })
      total += line.length
    })
    if (widths && Object.keys(widths).length) integerWidths?.set(sheets.length, widths)
    if (stack && hints) stack.sheets.set(sheets.length, hints)
    if (own && rows[0]?.length) formatGenerated(sheet)
    sheets.push(sheet)
  }
  if (!sheets.length) throw new Error('没有找到可读取的可见工作表。')
  return { kind: 'sheet', sheets, active: 0 }
}

type ReportStyle = { dimensions: number; layout: PivotLayout }

/** A report delivery contains exactly one values-only sheet. A formula must
 * never be reconstructed from a grouping label or the source workbook. */
export function writeReport(data: Pick<Worksheet, 'name' | 'rows' | 'percentFormats'> & ReportStyle) {
  const { name, rows, percentFormats, dimensions, layout } = data
  if (rows.some((line) => line.some((cell) => cell.startsWith('='))))
    throw new Error('报表交付版只允许数值和文字，请重新生成。')
  const sheet: Worksheet = { name: sheetName(name), rows, percentFormats }
  return workbookBytes({ kind: 'sheet', active: 0, sheets: [sheet] }, { dimensions, layout })
}

export function writeWorkbook(book: Workbook): Promise<Uint8Array> {
  return workbookBytes(book)
}

async function workbookBytes(book: Workbook, single?: ReportStyle) {
  const excel = new ExcelJS.Workbook()
  excel.creator = '灵元'
  excel.lastModifiedBy = '灵元'
  excel.calcProperties.fullCalcOnLoad = true
  const calculate = calculator(book)
  if (!single && book.sheets.some((s) => s.generated)) {
    validateOutput(book, calculate)
    if (book.sheets.every((s) => s.generated && !s.pivot)) excel.subject = sheetSubject
  }
  book.sheets.forEach((input, index) => {
    if (input.generated && !input.pivot && !single) {
      appendGenerated(excel, book, index, calculate)
      return
    }
    const report =
      single ??
      (input.pivot && !input.pivot.modified
        ? { dimensions: input.pivot.recipe.rows.length, layout: input.pivot.layout }
        : undefined)
    const subtotals = new Set(report?.layout.subtotals)
    const sheet = excel.addWorksheet(input.name, {
      views: [{ state: 'frozen', ySplit: 1, ...(report ? { xSplit: report.dimensions } : {}) }],
      pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0, orientation: 'landscape' },
    })
    if (report) {
      sheet.properties.tabColor = { argb: input.pivot?.stale ? 'FFC58719' : 'FF4C41B0' }
      sheet.pageSetup.printTitlesRow = '1:1'
      sheet.pageSetup.printTitlesColumn = report.dimensions === 2 ? 'A:B' : 'A:A'
    }
    const columns = widthOf(input.rows)
    if (columns > 0) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns } }
    const widths: number[] = Array(columns).fill(12)
    input.rows.forEach((line, rowIndex) => {
      const row = sheet.getRow(rowIndex + 1)
      const header = rowIndex === 0
      const subtotal = subtotals.has(rowIndex)
      const total = rowIndex === report?.layout.totalRow
      row.height = header ? (report ? 38 : 28) : subtotal || total ? 26 : 22
      line.forEach((raw, column) => {
        const side = report?.layout.totalColumn !== undefined && column >= report.layout.totalColumn
        if (!raw && !total && !subtotal && !side) return
        const cell = row.getCell(column + 1)
        const result = calculate(rowIndex, column, index)
        const formula = raw.startsWith('=') && !result.error ? portableFormula(raw, book) : null
        if (formula) {
          cell.value = { formula, result: result.value ?? 0 }
        } else {
          // Unsupported functions and externally linked formulas stay inert and visible.
          cell.value = raw.startsWith('=') ? raw : rawAtom(raw)
        }
        const width = Array.from(String(result.value ?? '')).reduce(
          (n, c) => n + (c.charCodeAt(0) > 127 ? 2 : 1),
          2,
        )
        widths[column] = Math.max(widths[column], Math.min(header && report ? 26 : 54, width))
        const format = input.percentFormats?.[address(rowIndex, column)]
        if (format) cell.numFmt = format
        else if (typeof cell.value === 'string' && (raw.startsWith("'") || /^(?:0\d+|\d{16,})$/.test(raw)))
          cell.numFmt = '@'
        else if (!raw.startsWith('=') && raw.trim().endsWith('%') && typeof result.value === 'number')
          cell.numFmt = '0.00%'
        else if (
          report &&
          column >= report.dimensions &&
          typeof result.value === 'number' &&
          Number.isInteger(result.value)
        )
          cell.numFmt = '#,##0'
        cell.font = {
          name: 'Microsoft YaHei',
          size: 11,
          bold: header || subtotal || total || side,
          color: {
            argb:
              header || total
                ? 'FFFFFFFF'
                : result.error
                  ? 'FFAF3737'
                  : subtotal
                    ? 'FF473995'
                    : side
                      ? 'FF155B58'
                      : 'FF222534',
          },
        }
        if (header || total || subtotal || side || rowIndex % 2 === 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: {
              argb: total
                ? 'FF354277'
                : header
                  ? side
                    ? 'FF19635F'
                    : 'FF554AC0'
                  : subtotal
                    ? 'FFEAE8FA'
                    : side
                      ? 'FFE9F7F3'
                      : 'FFF3F5FA',
            },
          }
        }
        cell.alignment = {
          vertical: 'middle',
          wrapText: true,
          ...(report && header ? { horizontal: 'center' as const } : {}),
        }
      })
    })
    widths.forEach((width, i) => {
      sheet.getColumn(i + 1).width = width
    })
  })
  // Compress once, after ordering the style properties for Office.
  const stored = await excel.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  return assembleWorkbook(new Uint8Array(stored))
}
