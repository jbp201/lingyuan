import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../../studio/sheets/xlsx-xml'
import { fieldNames, type Field } from './cards'
import { type Plan, type Step, yieldToScreen } from './delivery'
import { cellValue, tableFields } from './tables'

const width: Record<Field, number> = { front: 43, back: 68, hint: 32, tags: 24, source: 30, quote: 50 }
export async function workbook(file: Plan, signal: AbortSignal, step: Step) {
  signal.throwIfAborted()
  const book = new ExcelJS.Workbook()
  book.creator = book.lastModifiedBy = '灵元'
  book.title = file.title
  const keys = tableFields(file)
  const sheet = book.addWorksheet('学习卡片', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: {
      orientation: keys.length > 2 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToHeight: 0,
      fitToWidth: 1,
      printTitlesRow: '1:1',
    },
  })
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: file.cards.length + 1, column: keys.length },
  }
  keys.forEach((key, i) => {
    sheet.getColumn(i + 1).width = width[key]
  })
  for (let i = 0; i <= file.cards.length; i++) {
    if (i % 125 === 0) {
      step('正在写入表格 ' + i + ' / ' + file.cards.length)
      await yieldToScreen(signal)
    }
    const line = sheet.getRow(i + 1)
    let height = 1
    for (const [position, key] of keys.entries()) {
      const cell = line.getCell(position + 1)
      const value = i === 0 ? fieldNames[key] : cellValue(file.cards[i - 1], key)
      // Assign strings directly. Never use formula, url, or hyperlink objects.
      cell.value = value
      cell.numFmt = '@'
      cell.font = {
        name: 'Microsoft YaHei',
        size: 11,
        bold: i === 0 || position === 0,
        color: { argb: i === 0 ? 'FFFFFFFF' : position === 0 ? 'FF184B62' : 'FF152436' },
      }
      cell.alignment = { wrapText: true, vertical: i ? 'top' : 'middle', horizontal: 'left', indent: 1 }
      if (!i || i % 2 === 0)
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: !i ? 'FF19475D' : 'FFF0F6F8' } }
      const lines = value
        .split(/\r\n?|\n/)
        .reduce(
          (n, text) =>
            n +
            Math.max(
              1,
              Math.ceil((text.length + (text.match(/[^\x00-\x7f]/g)?.length || 0)) / (width[key] - 4)),
            ),
          0,
        )
      height = Math.max(height, lines)
    }
    line.height = i ? Math.min(400, 18 * height + 13) : 30
  }
  step('正在封装 Excel 工作簿')
  await yieldToScreen(signal)
  const raw = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  signal.throwIfAborted()
  return assembleWorkbook(new Uint8Array(raw))
}
