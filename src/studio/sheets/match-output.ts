import type { Workbook, Worksheet } from '../model'
import { address, maxCells, maxCols, maxRows, sheetName } from './delimited'
import { colLabel, columns, fieldName, sideName, targetColumn, type MatchInput } from './match-model'
import {
  decisions,
  selectedWrites,
  statusNames,
  type Change,
  type MatchRow,
  type Report,
} from './match-engine'
import { literal, reader } from './match-values'

export type Product = 'book' | 'copy' | 'issues' | 'summary'
export const products: Record<Product, string> = {
  book: '回填副本与差异表',
  copy: '仅回填副本',
  issues: '差异明细 Excel',
  summary: '仅汇总 Excel',
}
export const makesCopy = (product: Product) => product === 'book' || product === 'copy'
export type Delivery = { input: MatchInput; report: Report; product: Product; skip: number[] }

function summary(report: Report, skip: ReadonlySet<number>): Worksheet {
  const { stats: s } = report
  const c = s.counts
  const chosen = selectedWrites(report, skip)
  // This allowlist is intentionally independent of both workbooks. Even
  // sheet names, file names, mappings and key values stay out of this export.
  const data: [string, number, string][] = [
    ['主表明细', s.scanned.left, '行'],
    ['对照表明细', s.scanned.right, '行'],
    ['主表忽略整空行', s.skipped.left, '行'],
    ['对照表忽略整空行', s.skipped.right, '行'],
    ['一对一匹配', s.pairs, '对'],
    ['其中匹配键写法不同', s.adjusted, '对'],
    ['内容一致', c.same, '对'],
    ['可补充', c.fill, '对'],
    ['字段差异', c.different, '对'],
    ['仅主表', c.left, '行'],
    ['仅对照表', c.right, '行'],
    ['重复键', s.duplicateGroups, '组'],
    ['重复涉及两表记录', c.duplicate, '行'],
    ['主表涉及重复', s.bySide.left.duplicate, '行'],
    ['对照表涉及重复', s.bySide.right.duplicate, '行'],
    ['空键', c.blank, '行'],
    ['主表空键', s.bySide.left.blank, '行'],
    ['对照表空键', s.bySide.right.blank, '行'],
    ['主表异常键', s.bySide.left.invalid, '行'],
    ['对照表异常键', s.bySide.right.invalid, '行'],
    ['匹配后字段异常', s.pairs - c.same - c.fill - c.different, '对'],
    ['数值在容差内', s.tolerated, '格'],
    ['保护主表公式', s.protected, '格'],
    ['主动跳过回填', s.writeRows - chosen.rows, '行'],
    ['拟回填', chosen.rows, '行'],
    ['拟写入副本', chosen.cells, '格'],
    ['其中更新非空值', chosen.replaced, '格'],
  ]
  return {
    name: '核对汇总',
    rows: [['统计项', '数量', '单位'], ...data.map(([key, n, unit]) => [key, String(n), unit])],
  }
}
type Table = { name: string; width: number; lines: number }
const issues = (row: MatchRow) => row.changes.filter((c) => c.decision !== 'equivalent')
const splits = (n: number) => Math.max(1, Math.ceil(n / (maxRows - 1)))
export function deliveryInfo(input: MatchInput, report: Report, product: Product) {
  const {
    plan,
    left: { range },
  } = input
  const tables: Table[] = []
  if (makesCopy(product))
    tables.push({
      name: '回填副本',
      width: range.right - range.left + 1 + plan.fields.filter((f) => f.action === 'append').length,
      lines: range.bottom - range.top,
    })
  if (product !== 'copy')
    tables.push({ name: '核对汇总', width: 3, lines: summary(report, new Set()).rows.length - 1 })
  if (product === 'book' || product === 'issues') {
    const counts = report.stats.counts
    const n = plan.keys.length
    const extras = counts.blank + report.stats.bySide.left.invalid + report.stats.bySide.right.invalid
    const differences = report.rows.reduce((sum, row) => sum + issues(row).length, 0)
    tables.push({ name: '字段差异', width: 10 + n * 2, lines: differences })
    if (counts.left + counts.right)
      tables.push({ name: '单边记录', width: 3 + n, lines: counts.left + counts.right })
    if (counts.duplicate) tables.push({ name: '重复键', width: 4 + n, lines: counts.duplicate })
    if (extras) tables.push({ name: '空键与异常', width: 3 + n, lines: extras })
  }
  const pages = tables.reduce((n, t) => n + splits(t.lines), 0)
  const cells = tables.reduce((n, t) => n + (t.lines + splits(t.lines)) * t.width, 0)
  const blocked = cells > maxCells || pages > 48 || tables.some((t) => t.width > maxCols)
  return {
    tables,
    pages,
    cells,
    issue: blocked ? '超出工作簿的 25 万格、48 张表或 200 列上限，请缩小范围或改选分开生成。' : '',
  }
}

function copyOf(input: MatchInput, report: Report, skip: ReadonlySet<number>): Worksheet {
  const {
    left: { book, index, range },
    plan,
  } = input
  const sheet: Worksheet = { name: '回填副本', rows: [] }
  const read = reader(book, index, input.left.widths)
  const keyColumns = new Set(plan.keys.map((k) => k.left))
  const fills = new Map<number, Change[]>()
  for (const row of report.rows)
    if (row.left && row.right && !skip.has(row.left.row) && row.changes.some((c) => c.write))
      fills.set(row.left.row, row.changes)
  const target = plan.fields.map((field, i) => targetColumn(field, i, plan, range))
  const extra = target.flatMap((column, i) =>
    plan.fields[i].action === 'append' ? [{ column, title: plan.fields[i].title.trim() }] : [],
  )
  for (let row = range.top; row <= range.bottom; row++) {
    const line = Array<string>(range.right - range.left + 1 + extra.length).fill('')
    const formats = new Map<number, string>()
    for (let col = range.left; col <= range.right; col++) {
      const cell = read(row, col)
      const at = col - range.left
      const identifier = row === range.top || keyColumns.has(col)
      line[at] = identifier ? literal(cell.text) : cell.value
      if (!identifier && cell.percent) formats.set(at, cell.percent)
    }
    if (row === range.top) for (const add of extra) line[add.column] = literal(add.title)
    for (const change of fills.get(row) ?? []) {
      if (!change.write) continue
      const column = target[change.field]
      line[column] = change.write.value
      formats.delete(column)
      if (change.write.percent) formats.set(column, change.write.percent)
    }
    for (const [col, format] of formats) {
      sheet.percentFormats ??= {}
      sheet.percentFormats[address(row - range.top, col)] = format
    }
    sheet.rows.push(line)
  }
  return sheet
}

export function assembleResult({ input, report, product, skip }: Delivery): Workbook {
  const omitted = new Set(skip)
  const info = deliveryInfo(input, report, product)
  if (info.issue) throw new Error(info.issue)
  if (product === 'summary') return { kind: 'sheet', active: 0, sheets: [summary(report, omitted)] }
  const sheets: Worksheet[] = []
  if (makesCopy(product)) sheets.push(copyOf(input, report, omitted))
  if (product !== 'copy') sheets.push(summary(report, omitted))
  if (product === 'book' || product === 'issues') {
    const layout = columns(input)
    const { plan } = input
    const keyLabels = plan.keys.map(
      (key, n) =>
        '键 ' +
        (n + 1) +
        ' · ' +
        colLabel(layout.left, key.left) +
        ' / ' +
        colLabel(layout.right, key.right),
    )
    const single = ['所属表', '原始行号', ...keyLabels, '核对说明'].map(literal)
    const header = [
      '分类',
      '主表行',
      '对照行',
      ...plan.keys.map((key) => '主表 · ' + colLabel(layout.left, key.left)),
      ...plan.keys.map((key) => '对照 · ' + colLabel(layout.right, key.right)),
      '主表目标列',
      '对照字段',
      '主表原值',
      '对照值',
      '差额（对照减主表）',
      '副本处理',
      '说明',
    ].map(literal)
    const pages = new Map<string, Worksheet[]>()
    function push(name: string, fields: string[], row?: string[]) {
      const list = pages.get(name) ?? []
      if (!list.length || list.at(-1)!.rows.length >= maxRows) {
        const namePart = name + (list.length ? ' ' + (list.length + 1) : '')
        list.push({ name: sheetName(namePart), rows: [fields.slice()] })
        pages.set(name, list)
      }
      if (row) list.at(-1)!.rows.push(row)
    }
    push('字段差异', header)
    const duplicateHeader = ['重复组号', ...single]
    const ordered = report.rows.slice().sort((a, b) => (a.group ?? 0) - (b.group ?? 0))
    for (const row of ordered) {
      if (row.left && row.right) {
        for (const change of issues(row)) {
          const field = plan.fields[change.field]
          const skipped = change.write && omitted.has(row.left.row)
          push('字段差异', header, [
            statusNames[row.status],
            String(row.left.row + 1),
            String(row.right.row + 1),
            ...row.left.keys.map(literal),
            ...row.right.keys.map(literal),
            literal(fieldName(field, layout)),
            literal(colLabel(layout.right, field.right)),
            literal(change.left),
            literal(change.right),
            change.delta ?? '',
            skipped ? '手动跳过' : decisions[change.decision],
            literal(change.note ?? ''),
          ])
        }
      } else {
        const source = row.left ?? row.right!
        const name =
          row.status === 'duplicate'
            ? '重复键'
            : row.status === 'left' || row.status === 'right'
              ? '单边记录'
              : '空键与异常'
        push(name, row.group ? duplicateHeader : single, [
          ...(row.group ? [String(row.group)] : []),
          row.left ? sideName.left : sideName.right,
          String(source.row + 1),
          ...source.keys.map(literal),
          literal(row.note || statusNames[row.status]),
        ])
      }
    }
    for (const group of info.tables) if (pages.has(group.name)) sheets.push(...pages.get(group.name)!)
  }
  let cells = 0
  for (const sheet of sheets)
    for (const line of sheet.rows) {
      cells += line.length
      if (line.some((raw) => raw.length - (raw.startsWith("'") ? 1 : 0) > 32767))
        throw new Error('有单元格超过 32,767 个字符。请缩短原文后重试，或仅导出汇总。')
      if (line.some((raw) => raw.startsWith('='))) throw new Error('结果中发现未转为静态值的公式，已停止。')
    }
  if (cells !== info.cells || sheets.length !== info.pages)
    throw new Error('输出数量与预览不一致，请重新核对。')
  return { kind: 'sheet', active: 0, sheets }
}
