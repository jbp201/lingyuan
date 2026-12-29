import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../studio/sheets/xlsx-xml'
import { kinds, type Report, type Decisions } from './compare'
function pieces(value: string) {
  if (!value) return ['']
  const list: string[] = []
  for (let offset = 0; offset < value.length;) {
    const next = value.slice(offset, offset + 30000).replace(/[\uD800-\uDBFF]$/u, '')
    if (!next) throw Error('文字中含有无效字符，请先检查编码。')
    list.push(next)
    offset += next.length
  }
  return list
}
export async function checklist(report: Report, decisions: Decisions) {
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  const sheet = book.addWorksheet('改动核对表', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] })
  const write = (cells: (string | number)[], header = false) => {
    const row = sheet.addRow(cells)
    row.height = header
      ? 30
      : Math.min(380, 18 + 18 * Math.ceil(Math.max(...cells.map((x) => String(x).length)) / 25))
    for (const [i, v] of cells.entries()) {
      const cell = row.getCell(i + 1)
      if (typeof v === 'string') cell.numFmt = '@'
      cell.font = {
        name: 'Microsoft YaHei',
        size: 10,
        bold: header,
        color: { argb: header ? 'FFFFFFFF' : i === 5 ? 'FFA13445' : i === 6 ? 'FF097866' : 'FF242B3B' },
      }
      cell.alignment = { vertical: header ? 'middle' : 'top', horizontal: 'left', wrapText: true }
      if (header || row.number % 2 === 0)
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: header ? 'FF423D99' : 'FFF5F6FC' },
        }
    }
  }
  const header = ['编号', '原稿行', '修改稿行', '提醒', '选择', '原稿片段', '修改稿片段', '分段']
  write(header, true)
  for (const row of report.rows) {
    const decision = decisions.get(row.position),
      before = pieces(row.before),
      after = pieces(row.after)
    const count = Math.max(before.length, after.length)
    for (let i = 0; i < count; i++)
      write([
        row.position + 1,
        row.line,
        row.proposedLine,
        row.tags.map((t) => kinds[t]).join('、'),
        decision === 'adopt' ? '采用修改' : decision === 'keep' ? '保留原句' : '待核对',
        before[i] || '',
        after[i] || '',
        String(i + 1) + ' / ' + count,
      ])
  }
  ;[10, 11, 12, 22, 14, 48, 48, 10].forEach((w, i) => {
    sheet.getColumn(i + 1).width = w
  })
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: header.length } }
  return assembleWorkbook(new Uint8Array(await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })))
}
