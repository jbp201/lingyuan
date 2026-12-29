import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../sheets/xlsx-xml'
import { ensureOfficeText, tableRows, type Composition } from './writing'

const widths = [
  [10, 24, 14, 28, 13, 17, 16, 58, 50, 30, 30, 20, 33],
  [34, 14, 14, 14, 70],
  [22, 52, 35, 11, 36, 30, 38, 18],
  [12, 36, 30, 34, 34],
]
function lineCount(text: string, width: number) {
  return text
    .split('\n')
    .reduce(
      (n, line) =>
        n +
        Math.max(1, Math.ceil((line.length + (line.match(/[^\x00-\x7F]/g)?.length ?? 0)) / (width - 2))),
      0,
    )
}

export async function writeTable(data: Composition, evidence = false) {
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  for (const [i, [name, rows]] of tableRows(data, evidence).entries()) {
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    const dimensions = evidence && i === 0 ? [...widths[i], 26] : widths[i]
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: dimensions.length } }
    dimensions.forEach((width, at) => {
      sheet.getColumn(at + 1).width = width
    })
    for (const [n, fields] of rows.entries()) {
      const line = sheet.getRow(n + 1)
      const header = n === 0
      let height = 1
      for (const [j, value] of fields.entries()) {
        const cell = line.getCell(j + 1)
        ensureOfficeText(value)
        if (value.length > 32767) throw new Error('有文字超过 Excel 单元格容量，请分段后再导出。')
        // Plain strings with a Text format, including user text beginning with "=".
        cell.value = value
        cell.numFmt = '@'
        cell.font = {
          name: 'Microsoft YaHei',
          size: 11,
          bold: header,
          color: { argb: header ? 'FFFFFFFF' : 'FF1F2942' },
        }
        cell.alignment = { vertical: header ? 'middle' : 'top', wrapText: true }
        if (header || n % 2 === 0 || (i === 0 && j === 8))
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: header ? 'FF354F92' : i === 0 && j === 8 ? 'FFEAF7F2' : 'FFF1F5FC' },
          }
        height = Math.max(height, lineCount(value, dimensions[j]))
      }
      line.height = header ? 29 : Math.min(400, 12 + height * 18)
    }
  }
  const bytes = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  return assembleWorkbook(new Uint8Array(bytes))
}
