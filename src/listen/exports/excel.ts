import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../../studio/sheets/xlsx-xml'
import type { Delivery } from './plan'
import { columns } from './table'
import { paragraph } from './text'

export async function actionWorkbook(data: Delivery, signal: AbortSignal, step: (msg: string) => void) {
  signal.throwIfAborted()
  const actions = data.product === 'actions'
  const cols = columns(data)
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  book.title = data.title
  const sheet = book.addWorksheet(actions ? '行动清单' : '逐段校对', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: data.rows.length + 1, column: cols.length } }
  cols.forEach((col, i) => {
    sheet.getColumn(i + 1).width = col.width
  })
  for (let i = 0; i <= data.rows.length; i++) {
    if (i % 200 === 0) {
      signal.throwIfAborted()
      step('写入工作表 ' + i + ' / ' + data.rows.length)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    const line = sheet.getRow(i + 1)
    const header = i === 0
    let height = 1
    cols.forEach((col, n) => {
      const cell = line.getCell(n + 1)
      const raw = header ? col.name : col.get(data.rows[i - 1], i - 1)
      const value = typeof raw === 'string' ? paragraph(raw) : raw
      if (typeof value === 'string' && value.length > 32767)
        throw new Error('第 ' + i + ' 行内容超过单元格上限，请精简替换词或拆分原段。')
      // Text stays literal even for leading "=" or a deadline that resembles a date.
      cell.value = value
      cell.numFmt = typeof value === 'string' ? '@' : col.name.startsWith('识别') ? '0.0000' : '0'
      cell.alignment = {
        vertical: header ? 'middle' : 'top',
        wrapText: true,
        horizontal: n < 3 ? 'center' : 'left',
      }
      cell.font = {
        name: 'Microsoft YaHei',
        size: 11,
        bold: header,
        color: { argb: header ? 'FFFFFFFF' : 'FF182B3C' },
      }
      if (header || i % 2 === 0 || col.status)
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: header ? 'FF19445B' : col.status ? 'FFE3F4F0' : 'FFF1F6F9' },
        }
      if (!header && col.status)
        cell.dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"待安排,进行中,已完成,搁置"'],
        }
      if (typeof value === 'string') {
        height = Math.max(
          height,
          value
            .split('\n')
            .reduce(
              (sum, text) =>
                sum +
                Math.max(
                  1,
                  Math.ceil((text.length + (text.match(/[^\x00-\x7f]/g)?.length ?? 0)) / (col.width - 2)),
                ),
              0,
            ),
        )
      }
    })
    line.height = header ? 32 : Math.min(400, 15 + height * 18)
  }
  signal.throwIfAborted()
  step('封装 Excel 工作簿')
  const bytes = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  signal.throwIfAborted()
  return assembleWorkbook(new Uint8Array(bytes))
}
