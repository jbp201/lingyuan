import ExcelJS from 'exceljs'
import type { Workbook, Worksheet } from '../model'
import { exactBuffer } from '../ingest'
import { calculator, portableFormula, rawAtom } from './formula'
import { address, checkDimensions, sheetName, widthOf } from './delimited'
import { isPercentFormat, percentLiteral } from './percent'
import { assembleWorkbook, preservePercentEscapes, spreadsheetNamespaceCopy } from './xlsx-xml'

function importedValue(cell: ExcelJS.Cell, percent: boolean): string {
  const value = cell.value
  if (cell.isMerged && cell.master.address !== cell.address) return ''
  if (cell.formula) return '=' + cell.formula
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.startsWith('=') || value.startsWith("'") ? "'" + value : value
  if (value instanceof Date)
    return value
      .toISOString()
      .replace(/T00:00:00\.000Z$/, '')
      .replace('T', ' ')
      .replace(/\.000Z$/, '')
  if (typeof value === 'number' && percent) return percentLiteral(value)
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('')
    if ('text' in value) return value.text
    if ('error' in value) return value.error
  }
  return String(value)
}

async function openWorkbook(bytes: Uint8Array) {
  const excel = new ExcelJS.Workbook()
  await excel.xlsx.load(exactBuffer(bytes))
  return excel
}

export async function readWorkbook(bytes: Uint8Array): Promise<Workbook> {
  const input = preservePercentEscapes(bytes)
  const excel = await openWorkbook(input).catch(async (error: unknown) => {
    const copy = spreadsheetNamespaceCopy(input)
    if (!copy) throw error
    return openWorkbook(copy)
  })
  if (excel.worksheets.length > 48) throw new Error('工作表超过 48 张，请拆分后导入。')
  const sheets: Worksheet[] = []
  let total = 0
  for (const source of excel.worksheets) {
    if (source.state === 'veryHidden' || source.state === 'hidden') continue
    checkDimensions(source.rowCount, source.columnCount, total)
    const sheet: Worksheet = { name: sheetName(source.name, sheets), rows: [] }
    const { rows } = sheet
    source.eachRow((row, at) => {
      while (rows.length < at) rows.push([])
      const line = rows[at - 1]
      row.eachCell((cell, column) => {
        checkDimensions(at, column, total + column)
        while (line.length < column - 1) line.push('')
        const format = cell.numFmt
        const percent = isPercentFormat(format)
        line[column - 1] = importedValue(cell, percent)
        if (percent && line[column - 1]) {
          sheet.percentFormats ??= {}
          sheet.percentFormats[address(at - 1, column - 1)] = format
        }
      })
      total += line.length
    })
    sheets.push(sheet)
  }
  if (!sheets.length) throw new Error('没有找到可读取的可见工作表。')
  return { kind: 'sheet', sheets, active: 0 }
}

export async function writeWorkbook(book: Workbook): Promise<Uint8Array> {
  const excel = new ExcelJS.Workbook()
  excel.creator = '灵元'
  excel.lastModifiedBy = '灵元'
  excel.calcProperties.fullCalcOnLoad = true
  const calculate = calculator(book)
  book.sheets.forEach((input, index) => {
    const sheet = excel.addWorksheet(input.name, {
      views: [{ state: 'frozen', ySplit: 1 }],
      pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0, orientation: 'landscape' },
    })
    const columns = widthOf(input.rows)
    if (columns > 0) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns } }
    const widths: number[] = Array(columns).fill(12)
    input.rows.forEach((line, rowIndex) => {
      const row = sheet.getRow(rowIndex + 1)
      const header = rowIndex === 0
      row.height = header ? 28 : 22
      line.forEach((raw, column) => {
        if (!raw) return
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
        widths[column] = Math.max(widths[column], Math.min(54, width))
        const format = input.percentFormats?.[address(rowIndex, column)]
        if (format) cell.numFmt = format
        else if (!raw.startsWith('=') && raw.trim().endsWith('%') && typeof result.value === 'number')
          cell.numFmt = '0.00%'
        cell.font = {
          name: 'Microsoft YaHei',
          size: 11,
          bold: header,
          color: { argb: header ? 'FFFFFFFF' : result.error ? 'FFAF3737' : 'FF222534' },
        }
        if (header || rowIndex % 2 === 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: header ? 'FF554AC0' : 'FFF3F5FA' },
          }
        }
        cell.alignment = { vertical: 'middle', wrapText: true }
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
