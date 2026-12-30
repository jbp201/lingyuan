import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../../studio/sheets/xlsx-xml'
import type { ExportArgs } from './model'
import { summary } from './report'

const cyan = 'FF075F57',
  ink = 'FF253A3C'
export async function asExcel(args: ExportArgs, signal: AbortSignal) {
  const { lines, headers, widths, rows } = summary(args)
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  function make(
    name: string,
    labels: string[],
    sizes: number[],
    body: (string | number)[][],
    detail: boolean,
  ) {
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: detail ? 3 : 0, showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: detail ? 'landscape' : 'portrait',
        fitToPage: true,
        fitToWidth: detail ? 2 : 1,
        fitToHeight: 0,
        printTitlesRow: '1:1',
      },
    })
    sizes.forEach((size, i) => {
      sheet.getColumn(i + 1).width = size
    })
    for (const [index, line] of [labels, ...body].entries()) {
      const row = sheet.addRow(line)
      const wrapped = Math.max(
        ...line.map((x, j) => Math.ceil((String(x).length * 1.9) / Math.max(1, sizes[j] - 2))),
      )
      row.height = index ? Math.min(384, Math.max(30, 18 * wrapped + 8)) : 34
      row.eachCell((cell, n) => {
        if (typeof cell.value === 'string') cell.numFmt = '@'
        const change = detail && index > 0 && n === 4
        const color =
          change && line[3] === '删去页' ? 'FFA14420' : change && line[3] === '新增页' ? 'FF005D92' : ink
        cell.font = {
          name: 'Microsoft YaHei',
          size: 10,
          bold: !index || n === 1 || change,
          color: { argb: !index ? 'FFFFFFFF' : color },
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: detail && n <= 4 ? 'center' : 'left',
          wrapText: true,
        }
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: {
            argb: !index
              ? cyan
              : n === 6 && line[5] === '自动待核'
                ? 'FFFFEDD6'
                : index % 2
                  ? 'FFF0F6F5'
                  : 'FFFFFFFF',
          },
        }
      })
    }
    if (detail)
      sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: labels.length } }
  }
  signal.throwIfAborted()
  make('核对摘要', ['两版 PDF 对照', '范围和结果'], [18, 84], lines, false)
  make('逐页清单', headers, widths, rows, true)
  signal.throwIfAborted()
  const raw = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  signal.throwIfAborted()
  return assembleWorkbook(new Uint8Array(raw))
}
