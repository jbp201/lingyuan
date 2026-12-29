import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../../sheets/xlsx-xml'
import type { Project } from './model'
import { workbookData, type Publish } from './report'

export async function writeExcel(
  p: Project,
  options: Publish,
  signal: AbortSignal,
  update: (text: string) => void,
) {
  signal.throwIfAborted()
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  const tables = workbookData(p, options)
  for (const { title, widths, rows } of tables) {
    update('写入 ' + title)
    const sheet = book.addWorksheet(title, {
      views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: widths.length } }
    widths.forEach((w, j) => {
      sheet.getColumn(j + 1).width = w
    })
    for (const [i, fields] of rows.entries()) {
      if (i % 200 === 0) {
        signal.throwIfAborted()
        await new Promise<void>((done) => setTimeout(done, 0))
      }
      const row = sheet.getRow(i + 1)
      let height = 1
      fields.forEach((field, j) => {
        if (typeof field === 'string' && field.length > 32767)
          throw new Error(
            `「${title}」第 ${i + 1} 行文字超过 Excel 单格容量。可关闭附加摘要或导出项目备份。`,
          )
        const header = i === 0,
          cell = row.getCell(j + 1)
        cell.value = field
        cell.numFmt = typeof field === 'number' ? '0' : '@'
        cell.font = {
          name: 'Microsoft YaHei',
          size: 11,
          bold: header,
          color: { argb: header ? 'FFFFFFFF' : 'FF173447' },
        }
        cell.alignment = { vertical: header ? 'middle' : 'top', wrapText: true }
        if (header || i % 2 === 0)
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: header ? 'FF126760' : 'FFEFF7F5' },
          }
        if (typeof field === 'string') {
          const count = field
            .split('\n')
            .reduce(
              (n, s) =>
                n +
                Math.max(
                  1,
                  Math.ceil((s.length + (s.match(/[^\x00-\x7f]/g)?.length ?? 0)) / (widths[j] - 2)),
                ),
              0,
            )
          height = Math.max(height, count)
        }
      })
      row.height = !i ? 30 : Math.min(400, 12 + 18 * height)
    }
  }
  signal.throwIfAborted()
  update('封装 Excel 工作簿')
  const bytes = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  signal.throwIfAborted()
  return assembleWorkbook(new Uint8Array(bytes))
}
