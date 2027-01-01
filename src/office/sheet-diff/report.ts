import ExcelJS from 'exceljs'
import { assembleWorkbook } from '../../studio/sheets/xlsx-xml'
import { address, maxRows } from '../../studio/sheets/delimited'
import { validText } from '../../studio/sheets/stack/values'
import { cell, keyValues, describe, lineCount, type Group, type Report } from './compare'
import { fieldName, type Side } from './table'

export interface Output {
  report: Report
  rows: Group[]
  titles: Record<Side, string>
  versions: Record<Side, string>
  category: string
  search: boolean
}

const issue = () => Error('核对表过大，请按编号或差异类型筛选后再导出。')

/** Every source-supplied field is an XLSX text cell, never an expression,
 * hyperlink, name, source comment or worksheet title. No source workbook
 * file, selected or otherwise, is opened by this exporter. */
export function detailRows({ report, rows }: Output) {
  if (lineCount(rows) >= maxRows) throw issue()
  const { map } = report
  const lines = [
    [
      '核对结果',
      '编号',
      '第二列',
      '旧表位置',
      '现表位置',
      '旧表字段',
      '现表字段',
      '旧值',
      '现值',
      '旧值类型',
      '现值类型',
      '提示',
    ],
  ]
  let chars = 0
  const add = (line: string[]) => {
    chars += line.reduce((n, v) => n + v.length, 0)
    if (chars > 4000000) throw issue()
    lines.push(line)
  }
  const where = (side: Side, y?: number) =>
    y === undefined ? '' : map.keys.map((k) => address(y, k[side].column)).join(' / ')
  for (const r of rows) {
    const label = describe(report, r.status)
    if (r.issue) {
      for (const side of ['left', 'right'] as const)
        for (const y of r[side]) {
          const [key, extra = ''] = keyValues(map, side, y)
          add([
            label,
            key,
            extra,
            side === 'left' ? where(side, y) : '',
            side === 'right' ? where(side, y) : '',
            '',
            '',
            '',
            '',
            '',
            '',
            r.issue,
          ])
        }
      continue
    }

    const [key, extra = ''] = r.keys
    if (!r.differences.length) {
      add([
        label,
        key,
        extra,
        where('left', r.left[0]),
        where('right', r.right[0]),
        '',
        '',
        '',
        '',
        '',
        '',
        r.zeros ? '两边另有仅前导零不同的编号，未自动合并' : '',
      ])
      continue
    }
    for (const n of r.differences) {
      const pair = map.values[n]
      const a = cell(map.left, r.left[0], pair.left.column),
        b = cell(map.right, r.right[0], pair.right.column)
      add([
        label,
        key,
        extra,
        address(r.left[0], pair.left.column),
        address(r.right[0], pair.right.column),
        fieldName(pair.left),
        fieldName(pair.right),
        a.text,
        b.text,
        a.type,
        b.type,
        [
          a.type === '公式原文' || b.type === '公式原文' ? '公式变化' : a.text !== b.text ? '内容变化' : '',
          a.type !== b.type ? '类型变化' : '',
        ]
          .filter(Boolean)
          .join('、'),
      ])
    }
  }
  return lines
}

function context({ report, titles, versions, category, search }: Output) {
  const { map } = report
  const a = map.left,
    b = map.right
  return [
    ['核对范围', '旧表', '现表'],
    ['已保存的工作簿', titles.left, titles.right],
    ['版本与保存时间', versions.left, versions.right],
    ['工作表', a.name, b.name],
    ['表头行', String(a.header + 1), String(b.header + 1)],
    ['末行', String(a.last + 1), String(b.last + 1)],
    ...map.keys.map((k, i) => ['编号列 ' + (i + 1), fieldName(k.left), fieldName(k.right)]),
    ...map.values.map((p) => ['已配对字段', fieldName(p.left), fieldName(p.right)]),
    ...map.oldOnly.map((f) => ['未比较的列', fieldName(f), '']),
    ...map.newOnly.map((f) => ['未比较的列', '', fieldName(f)]),
    ['导出筛选', category, search ? '仅导出编号搜索结果' : '未搜索编号'],
    ['提示', '原始文字，公式不重算', '未配对的列不参与判断'],
  ]
}

export async function writeReport(input: Output) {
  const book = new ExcelJS.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'

  const add = (name: string, rows: string[][], widths: number[], detail = false) => {
    const page = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: detail ? 2 : 1 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    page.pageSetup.printTitlesRow = '1:1'
    for (const [i, values] of rows.entries()) {
      if (!values.every(validText)) throw Error('某个单元格过长或含有 Excel 不支持的字符，未生成文件。')
      const row = page.addRow(values)
      row.height = i
        ? Math.min(
            285,
            Math.max(28, ...values.map((s, k) => 16 * Math.ceil((s.length * 1.7) / widths[k]) + 10)),
          )
        : 30
      for (const [k] of values.entries()) {
        const cell = row.getCell(k + 1)
        cell.numFmt = '@'
        cell.font = {
          name: 'Microsoft YaHei',
          size: 10,
          bold: i === 0,
          color: {
            argb: !i
              ? 'FFFFFFFF'
              : detail && k === 7
                ? 'FFA34637'
                : detail && k === 8
                  ? 'FF00685F'
                  : 'FF1C342F',
          },
        }
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
        if (!i || i % 2 === 0)
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i ? 'FFF0F6F5' : 'FF145850' } }
      }
    }
    widths.forEach((w, i) => (page.getColumn(i + 1).width = w))
    if (detail)
      page.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: widths.length } }
  }
  add('差异明细', detailRows(input), [16, 22, 18, 16, 16, 22, 22, 30, 30, 14, 14, 34], true)
  add('核对范围', context(input), [22, 42, 42])
  const stored = await book.xlsx.writeBuffer({ zip: { compression: 'STORE' } })
  return assembleWorkbook(new Uint8Array(stored))
}
