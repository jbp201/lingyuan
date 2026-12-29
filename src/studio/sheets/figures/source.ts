import type { Workbook, Worksheet } from '../../model'
import { address, columnName } from '../delimited'
import { summaryRow, type Calculate } from '../analysis'
import { displayCell, rawAtom } from '../formula'
import { cellError } from '../pivot-fields'
import { reportStatus, sourceIndex } from '../pivot-workbook'
import { totalLine } from '../generated/types'
import { rangeName, parseRange, type Range } from '../ranges'
import type { Columns, DataSource, Field, Reading, RecordRow } from './model'

export const rowField: Field = { col: -1, letter: '', name: '原表行号', label: '原表行号', unit: '' }
export const clean = (s: string) =>
  s
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
export function bounds(sheet: Worksheet): Range {
  let top = Infinity,
    bottom = -1,
    left = Infinity,
    right = -1
  for (const [row, line] of sheet.rows.entries())
    for (const [col, value] of line.entries()) {
      if (!value?.trim()) continue
      top = Math.min(row, top)
      bottom = row
      left = Math.min(col, left)
      right = Math.max(col, right)
    }
  return bottom < 0 ? { top: 0, left: 0, bottom: 0, right: 0 } : { top, bottom, left, right }
}

const units =
  /^(?:[%‰℃℉°元个家人项例份台所次张只年天日周月件册岁组篇秒米克吨升分时度页本套条场节杯块车箱批单套间班辆科室头棵株粒台瓶小时分钟]+|百元|千元|万元|百万元|亿元|人民币|美元|欧元|英镑|日元|元\/人|元\/件|人次|人时|学分|分数|分贝|百分点|摄氏度|毫米|厘米|千米|公里|平方米|公顷|毫升|千克|公斤|毫克|微克|毫秒|元\/月|人\/天|人\/组|[kKMGTmunμµcd]?(?:g|s|m|l|L|t|W|V|A|Ω|Hz|Pa|J|N|B|h|K|F|mol|rad|dB|cal)(?:[²³23])?(?:\/[KkMmμµ]?(?:g|s|m|L|h|l|mol)(?:[²³23])?)?|min|ppm|ppb|rpm|kWh|°[CF]|[$¥￥€]|CNY|USD|EUR)$/u
export function normalizeUnit(s: string) {
  const value = s.trim().replaceAll('％', '%')
  if (/^(?:元|人民币|CNY|[¥￥])$/.test(value)) return '元'
  if (/^(?:美元|USD|\x24)$/.test(value)) return '美元'
  if (/^(?:欧元|EUR|€)$/.test(value)) return '欧元'
  if (value === '°C' || value === '摄氏度') return '℃'
  return value
}
export function field(col: number, display: string): Field {
  const letter = columnName(col)
  const name = clean(display) || letter + ' 列'
  const found =
    name.match(/\s*[\[（(【]([^\]）)】]+)[\]）)】]\s*$/u) ??
    name.match(/\s*[\/／]\s*([^（(）)]{1,18})$/u) ??
    name.match(/\s*([％%℃℉]|°C)$/)
  const unit = found && units.test(found[1].trim().replaceAll('％', '%')) ? normalizeUnit(found[1]) : ''
  return {
    col,
    letter,
    name,
    label: unit
      ? name
          .slice(0, found!.index)
          .replace(/[\/／]\s*$/, '')
          .trim() || name
      : name,
    unit,
  }
}

function asTextNumber(value: string) {
  const text = value.trim().normalize('NFKC').replace(/^−/, '-')
  const input = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?%?$/.test(text) ? text.replaceAll(',', '') : text
  if (input.replace(/\D/g, '').length > 15) return
  const n = rawAtom(input)
  if (typeof n === 'number') return { value: n, percent: input.endsWith('%') }
}

export function readCell(
  sheet: Worksheet,
  evaluate: Calculate,
  row: number,
  col: number,
  parseText: boolean,
): Reading {
  if (col === -1)
    return {
      row,
      col,
      address: '第 ' + (row + 1) + ' 行',
      display: String(row + 1),
      raw: '',
      numeric: row + 1,
    }
  const raw = sheet.rows[row]?.[col] ?? ''
  const result = evaluate(row, col)
  const value = result.value
  const display = displayCell(sheet, row, col, value)
  const base = { row, col, address: address(row, col), raw, display }
  if (cellError(result) && !raw.startsWith("'"))
    return { ...base, issue: '错误', detail: result.error || '表格错误值' }
  if (value === null || (typeof value === 'string' && !value.trim())) return { ...base, issue: '空白' }
  const kind = sheet.generated?.columns[col]?.kind
  if (row > 0 && (kind === 'date' || kind === 'datetime')) return { ...base, issue: '日期' }
  if (typeof value === 'boolean') return { ...base, issue: '逻辑值' }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const unit = display.match(/^[+-]?([¥￥$€])/u)?.[1]
    return {
      ...base,
      numeric: value,
      percent: /[%％]/.test(display),
      unit: unit ? normalizeUnit(unit) : undefined,
    }
  }
  const parsed = parseText && typeof value === 'string' ? asTextNumber(value) : undefined
  if (parsed) return { ...base, numeric: parsed.value, percent: parsed.percent, converted: true }
  return { ...base, issue: '文本' }
}

export function chooseColumns(book: Workbook, evaluate: Calculate, area: Range, header?: boolean): Columns {
  const sheet = book.sheets[book.active]
  const width = area.right - area.left + 1
  const cols = Array.from({ length: width }, (_, i) => area.left + i)
  const start = cols.map((col) => readCell(sheet, evaluate, area.top, col, false))
  const words = start.filter((v) => v.issue === '文本').length
  const groups =
    /^(?:项目|指标|组别|部门|地区|校区|课程|分类|类别|分组|产品|时间|月份|日期|区域|样点|站点|年份|category|group)$/i
  const years =
    groups.test(clean(start[0].display)) &&
    start.length > 1 &&
    start.slice(1).every((c) => /^(?:19|20|21)\d{2}$/.test(c.display))
  const hasHeader =
    header ??
    (area.bottom > area.top &&
      ((!!(sheet.generated || sheet.pivot) && area.top === 0) ||
        years ||
        (words >= Math.min(width, 2) && !start.some((v) => v.numeric !== undefined))))
  const fields = start.map((entry, i) => field(cols[i], hasHeader && !entry.detail ? entry.display : ''))
  const category = width > 1 ? area.left : -1
  const metrics: number[] = []
  const first = area.top + Number(hasHeader)
  let firstUnit = '',
    firstType: boolean | undefined
  for (const f of fields) {
    if (f.col === category) continue
    if (/(?:误差|标准差|标准误|置信区间|不确定度|半宽|±|\b(?:sd|se|sem|error)\b)/i.test(f.name)) continue
    if (
      sheet.pivot &&
      !sheet.pivot.modified &&
      sheet.pivot.layout.totalColumn !== undefined &&
      f.col >= sheet.pivot.layout.totalColumn &&
      metrics.length
    )
      continue
    for (let y = first; y <= Math.min(area.bottom, first + 16); y++) {
      const cell = readCell(sheet, evaluate, y, f.col, false)
      if (cell.numeric === undefined) continue
      const unit = f.unit || cell.unit || ''
      if (!metrics.length) {
        firstType = !!cell.percent
        firstUnit = unit
      }
      if (firstType === !!cell.percent && firstUnit === unit) metrics.push(f.col)
      break
    }
    if (metrics.length >= 2) break
  }
  if (!metrics.length) metrics.push(cols.at(-1)!)
  return { area, header: hasHeader, fields, category, metrics, spread: {} }
}
export function chooseArea(raw: string, sheet: Worksheet) {
  const area = parseRange(raw.trim().normalize('NFKC'))
  if (!area) throw Error('请填写一个矩形区域，例如 A1:D12。')
  if (area.top >= sheet.rows.length) throw Error('起始行在工作表数据之外。')
  return area
}

/** Read at most the selected columns. Values come from the workbook's
 * formula evaluator. Number formatting is used for unit detection and
 * category names only, never as the source of the measured magnitude. */
export async function collect(
  book: Workbook,
  evaluate: Calculate,
  fields: Columns,
  parseText: boolean,
  signal: AbortSignal,
): Promise<DataSource> {
  const sheet = book.sheets[book.active]
  const { area, header, metrics, category } = fields
  const key = category === -1 ? rowField : fields.fields.find((f) => f.col === category)
  const measures = metrics.map((col) => fields.fields.find((f) => f.col === col)!)
  if (
    !key ||
    !measures.length ||
    measures.some((f) => !f || f.col === category) ||
    new Set(metrics).size !== metrics.length
  )
    throw Error('至少选择一个与类别列不同的数值系列。')
  const errors = metrics.map((c) => fields.spread[c])
  if (
    errors.some(
      (x) =>
        x !== undefined &&
        (x === category || metrics.includes(x) || !fields.fields.some((f) => f.col === x)),
    )
  )
    throw Error('误差列不能与类别列或数值列重复，请重新选择。')
  if (header && area.top === area.bottom) throw Error('范围只含表头。请增加数据行或取消「首行是列名」。')
  const pivot = sheet.pivot
  const totals = new Set<number>(pivot && !pivot.modified ? pivot.layout.subtotals : [])
  if (pivot && !pivot.modified && pivot.layout.totalRow !== undefined) totals.add(pivot.layout.totalRow)
  let last = performance.now()
  const records: RecordRow[] = []
  for (let y = area.top + Number(header); y <= area.bottom; y++) {
    signal.throwIfAborted()
    const all = sheet.rows[y] ?? []
    const row = all.slice(area.left, area.right + 1)
    const total =
      totals.has(y) ||
      summaryRow(row) ||
      summaryRow(all) ||
      totalLine(row) ||
      (!!sheet.generated && totalLine(all)) ||
      (!!pivot?.modified && all.slice(0, pivot.recipe.rows.length).some((name) => summaryRow([name])))
    const x = readCell(sheet, evaluate, y, category, parseText)
    const cells = metrics.map((col) => readCell(sheet, evaluate, y, col, parseText))
    records.push({
      row: y,
      key: x,
      cells,
      total,
      errors: errors.map((c) => (c === undefined ? undefined : readCell(sheet, evaluate, y, c, parseText))),
    })
    if (performance.now() - last > 13) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      last = performance.now()
    }
  }
  signal.throwIfAborted()
  return {
    name: sheet.name,
    range: rangeName(area),
    fields,
    key,
    metrics: measures,
    records,
    pivot: pivot ? reportStatus(book, pivot) : undefined,
    stale: !!pivot && (!!pivot.stale || !!pivot.modified || sourceIndex(book, pivot) < 0),
  }
}
