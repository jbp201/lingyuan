import type { Workbook, Worksheet } from '../model'
import { address, columnName, widthOf } from './delimited'
import { calculator, displayCell, rawAtom, type Result } from './formula'
import type { Calculate } from './analysis'
import type { Range } from './ranges'
import type { Operation, Period, PivotAxis, PivotField, PivotMetric, PivotRecipe } from './pivot-model'

export const periodLabels: Record<Period, string> = {
  value: '原始分类',
  month: '按月',
  quarter: '按季度',
  year: '按年',
}
export const operationLabels: Record<Operation, string> = {
  sum: '求和',
  average: '平均',
  count: '数值计数',
  rows: '记录数',
  min: '最小值',
  max: '最大值',
  ratio: '合计之比',
}
export interface Header {
  field: PivotField
  caption: string
  label: string
}
export interface Bucket {
  id: string
  label: string
  issue?: 'empty' | 'error' | 'date'
}
export const blankBucket: Bucket = { id: 'blank', label: '（空白）', issue: 'empty' }
const invalidDate: Bucket = { id: 'date?', label: '（日期待核对）', issue: 'date' }
const errorBucket: Bucket = { id: 'error', label: '（错误值）', issue: 'error' }

export function caption(field: PivotField) {
  return field.header || (field.column < 0 ? '未绑定字段' : '列 ' + columnName(field.column))
}

/** Keep row labels, identifiers and user-provided headings as text in the
 * grid and in Excel, even if they happen to resemble formulas or numbers. */
export function textCell(value: string) {
  if (!value) return ''
  if (value.length > 32767) throw new Error('分组名称过长，请先缩短明细中的标签。')
  return /^[=+'@-]/.test(value) || rawAtom(value) !== value ? "'" + value : value
}

export function metricTitle(metric: PivotMetric) {
  if (metric.label.trim()) return metric.label.trim()
  if (metric.op === 'rows') return '记录数'
  const name = metric.field ? caption(metric.field) : '数值'
  if (metric.op === 'ratio')
    return name + ' / ' + (metric.denominator ? caption(metric.denominator) : '分母')
  return name + ' · ' + operationLabels[metric.op]
}

export function pivotHeaders(sheet: Worksheet, r: Range, calculate: Calculate, index: number): Header[] {
  const fields = Array.from({ length: r.right - r.left + 1 }, (_, i) => {
    const column = r.left + i
    const result = calculate(r.top, column, index)
    const header = result.error ? '' : displayCell(sheet, r.top, column, result.value).trim()
    return { column, header }
  })
  const counts = new Map<string, number>()
  for (const { header } of fields) counts.set(header, (counts.get(header) ?? 0) + 1)
  return fields.map((field) => {
    const letter = columnName(field.column)
    const name = caption(field)
    return {
      field,
      caption: field.header && counts.get(field.header)! > 1 ? name + ' (' + letter + ')' : name,
      label: letter + ' · ' + (field.header || '无表头'),
    }
  })
}

export function pivotRange(sheet: Worksheet): Range {
  const top = sheet.rows
    .slice(0, 12)
    .findIndex(
      (line) => line.filter((cell) => cell.trim() && typeof rawAtom(cell) === 'string').length >= 2,
    )
  return {
    top: Math.max(0, top),
    left: 0,
    bottom: Math.max(0, sheet.rows.length - 1),
    right: Math.max(0, widthOf(sheet.rows) - 1),
  }
}

function rebindField(field: PivotField, headers: Header[], different: boolean): PivotField {
  const fixed = headers.find((item) => item.field.column === field.column)?.field
  if (!different && fixed?.header === field.header) return fixed
  const choices = field.header ? headers.filter((item) => item.field.header === field.header) : []
  return choices.length === 1 ? choices[0].field : { ...field, column: -1 }
}

export function rebindRecipe(
  recipe: PivotRecipe,
  range: Range,
  headers: Header[],
  different = false,
): PivotRecipe {
  const bind = (f: PivotField) => rebindField(f, headers, different)
  return {
    ...recipe,
    range,
    rows: recipe.rows.map(bind),
    columns: recipe.columns && {
      ...recipe.columns,
      field: bind(recipe.columns.field),
      yearField: recipe.columns.yearField && bind(recipe.columns.yearField),
    },
    metrics: recipe.metrics.map((m) => ({
      ...m,
      field: m.field && bind(m.field),
      denominator: m.denominator && bind(m.denominator),
    })),
    filters: recipe.filters.map((f) => ({
      ...f,
      field: bind(f.field),
      yearField: f.yearField && bind(f.yearField),
    })),
  }
}

export function recipeFields(recipe: PivotRecipe) {
  return [
    ...recipe.rows,
    recipe.columns?.field,
    recipe.columns?.yearField,
    ...recipe.metrics.flatMap((m) => [m.field, m.denominator]),
    ...recipe.filters.flatMap((item) => [item.field, item.yearField]),
  ].filter((field): field is PivotField => !!field)
}

const isYear = /^(?:年份|年度|年|会计年度|year)$/i
export function groupingFor(field: PivotField, headers: Header[], choice?: Period): PivotAxis {
  const header = field.header
  const period =
    choice ??
    (/季度|quarter/i.test(header)
      ? 'quarter'
      : isYear.test(header)
        ? 'year'
        : /日期|月份|年月|期间|月度|时间|^月$|date|month|period/i.test(header)
          ? 'month'
          : 'value')
  const yearField =
    period !== 'value' && /^(?:月份|月度|月|季度|季|month|quarter)$/i.test(header)
      ? headers.find((h) => h.field.column !== field.column && isYear.test(h.field.header))?.field
      : undefined
  return { field, period, yearField }
}

/** Calendar components, deliberately independent of system locale/timezone.
 * Numeric Excel serials are ambiguous in a text grid and are never guessed. */
export function periodBucket(
  input: string,
  period: Exclude<Period, 'value'>,
  separateYear?: string,
): Bucket {
  const value = input.trim()
  const yearPart = separateYear === undefined ? '' : /^([1-9]\d{3})年?$/.exec(separateYear.trim())?.[1]
  if (yearPart === undefined) return invalidDate
  const monthOnly = /^(0?[1-9]|1[0-2])(?:月)?$/.exec(value)
  const yearOnly = /^([1-9]\d{3})年?$/.exec(value)
  if (yearOnly && period === 'year')
    return yearPart && yearPart !== yearOnly[1]
      ? invalidDate
      : { id: 'y:' + yearOnly[1], label: yearOnly[1] + '年' }
  const calendar =
    /^([1-9]\d{3})([-/.])(\d{1,2})(?:\2(\d{1,2})(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/.exec(
      value,
    )
  const compact = /^([1-9]\d{3})(\d{2})(\d{2})?$/.exec(value)
  const chinese = /^([1-9]\d{3})年\s*(\d{1,2})月(?:\s*(\d{1,2})日?)?$/.exec(value)
  const quarter = /^(?:([1-9]\d{3})年?)?\s*(?:Q([1-4])|第?([1-4一二三四])季度)$/i.exec(value)
  let year = '',
    month = 0,
    day = 1
  if (calendar) {
    year = calendar[1]
    month = Number(calendar[3])
    day = Number(calendar[4] ?? 1)
  } else if (compact || chinese) {
    const data = (compact ?? chinese)!
    year = data[1]
    month = Number(data[2])
    day = Number(data[3] ?? 1)
  } else if (monthOnly && (period !== 'year' || yearPart)) {
    year = yearPart
    month = Number(monthOnly[1])
  } else if (quarter && period !== 'month') {
    year = quarter[1] || yearPart
    const raw = quarter[2] ?? quarter[3]
    month = (Number(raw) || '一二三四'.indexOf(raw) + 1) * 3
  } else return invalidDate
  if ((yearPart && yearPart !== year) || (!year && period === 'year')) return invalidDate
  const y = Number(year)
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (month < 1 || month > 12 || day < 1 || day > lengths[month - 1]) return invalidDate
  if (period === 'year') return { id: 'y:' + year, label: year + '年' }
  if (period === 'quarter') {
    const q = Math.ceil(month / 3)
    return { id: 'q:' + year + '-' + q, label: (year ? year + ' ' : '') + 'Q' + q }
  }
  const m = String(month).padStart(2, '0')
  return { id: 'm:' + year + '-' + m, label: year ? year + '-' + m : m + '月' }
}
export function cellError(result: Result) {
  return (
    !!result.error ||
    (typeof result.value === 'string' &&
      /^#(?:N\/A|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|NULL!|SPILL!|CALC!|CYCLE!|LIMIT!)$/i.test(
        result.value.trim(),
      ))
  )
}
export function bucket(
  sheet: Worksheet,
  row: number,
  field: PivotField,
  period: Period,
  result: Result,
  year?: Result,
): Bucket {
  if (cellError(result)) return errorBucket
  const value = result.value
  if (value === null || (typeof value === 'string' && !value.trim())) return blankBucket
  if (period !== 'value')
    return periodBucket(String(value), period, year ? String(year.value ?? '') : undefined)
  const label = displayCell(sheet, row, field.column, value).trim()
  const id =
    typeof value === 'string'
      ? 's:' + value.trim()
      : typeof value === 'number'
        ? 'n:' + value
        : 'b:' + value
  return { id, label }
}
const order = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export function bucketOrder(a: Bucket, b: Bucket) {
  if (!!a.issue !== !!b.issue) return a.issue ? 1 : -1
  return order.compare(a.label, b.label) || a.id.localeCompare(b.id)
}

// A text identifier "1" and the number 1 must not be collapsed or exported
// as two indistinguishable labels. Literal "总计" is also a valid category.
export function distinctBuckets<T extends Bucket>(values: T[]): T[] {
  const counts = new Map<string, number>()
  const used = new Set<string>()
  for (const item of values) counts.set(item.label, (counts.get(item.label) ?? 0) + 1)
  return values.map((item) => {
    const original = item.label
    const reserved = /^(?:小计|总计|合计|（(?:空白|错误值|日期待核对)）)$/.test(original)
    let name = original
    if (!item.issue && (reserved || counts.get(original)! > 1)) {
      const type = item.id.startsWith('s:')
        ? '文本'
        : item.id.startsWith('n:')
          ? '数值'
          : item.id.startsWith('b:')
            ? '逻辑值'
            : '分类'
      name += '（' + type + '）'
    }
    let label = name
    for (let i = 2; used.has(label); i++) label = name + ' (' + i + ')'
    used.add(label)
    return label === original ? item : { ...item, label }
  })
}

export function isPercent(sheet: Worksheet, row: number, column: number) {
  const raw = sheet.rows[row]?.[column]?.trim()
  return (
    !!sheet.percentFormats?.[address(row, column)] || !!(raw && !raw.startsWith('=') && raw.endsWith('%'))
  )
}

export function recommended(book: Workbook, index: number, selection?: Range): PivotRecipe {
  const sheet = book.sheets[index]
  const chosen = selection && selection.bottom > selection.top && selection.right >= selection.left
  const range = chosen ? selection : pivotRange(sheet)
  const calculate = calculator(book)
  const headers = pivotHeaders(sheet, range, calculate, index)
  const sample = Array.from(
    { length: Math.max(0, Math.min(72, range.bottom - range.top)) },
    (_, i) => range.top + 1 + i,
  )
  // This pass only proposes defaults. Avoid evaluating entire calculated
  // columns in the UI before the user can open the settings.
  const profiles = new Map<number, { numeric: boolean; calendar: boolean }>()
  let reads = 0
  const inspect = calculator(book, () => {
    if (++reads > 100_000) throw new Error('推荐采样完成')
  })
  function profile({ field: { column } }: Header) {
    const prior = profiles.get(column)
    if (prior) return prior
    let numeric = false,
      calendar = false,
      formulas = 0
    for (const row of sample) {
      const raw = sheet.rows[row]?.[column] ?? ''
      if (!raw.trim()) continue
      if (raw.startsWith('=') && (++formulas > 3 || reads > 100_000)) continue
      const value = raw.startsWith('=') ? inspect(row, column, index).value : rawAtom(raw)
      if (typeof value === 'number') numeric = true
      if (typeof value === 'string' && value.length >= 6 && !periodBucket(value, 'month').issue)
        calendar = true
      if (numeric || calendar) break
    }
    const summary = { numeric, calendar }
    profiles.set(column, summary)
    return summary
  }
  const numeric = (h: Header) => profile(h).numeric
  const date =
    headers.find((h) =>
      /日期|月份|年月|期间|月度|时间|季度|^月$|date|month|period|quarter/i.test(h.caption),
    ) ??
    headers.find((h) => !/编号|代码|^id$/i.test(h.caption) && profile(h).calendar) ??
    headers.find((h) => isYear.test(h.caption))
  const unit =
    headers.find(
      (h) =>
        h !== date &&
        /单位|机构|公司|部门|区域|团队|班级|分类|地区|门店|组别|科目|department|unit/i.test(h.caption),
    ) ??
    headers.find((h) => h !== date && !numeric(h)) ??
    headers[0]
  const second = headers.find(
    (h) => h !== unit && h !== date && /^指标(?:名称|项目)?$/.test(h.caption) && !numeric(h),
  )
  const numbers = headers.filter(
    (h) =>
      h !== date &&
      h !== unit &&
      h !== second &&
      !isYear.test(h.field.header) &&
      !/序号|电话|编号|身份证|手机|代码|^id$/i.test(h.caption) &&
      numeric(h),
  )
  const target = numbers.find(
    (h) => /目标|预算|计划|应收|任务量/.test(h.caption) && !h.caption.includes('率'),
  )
  const actual = numbers.find(
    (h) =>
      h !== target && /实绩|实际|实收|已用|完成|执行|支出/.test(h.caption) && !h.caption.includes('率'),
  )
  const measure = (h: Header): PivotMetric => {
    const percent = sample.some((row) => isPercent(sheet, row, h.field.column))
    return { op: percent ? 'average' : 'sum', field: h.field, label: '', format: 'auto' }
  }
  const metrics: PivotMetric[] =
    target && actual
      ? [
          { ...measure(target), label: target.caption.slice(0, 80) },
          { ...measure(actual), label: actual.caption.slice(0, 80) },
          {
            op: 'ratio',
            field: actual.field,
            denominator: target.field,
            label: '完成率',
            format: 'percent',
          },
        ]
      : numbers.length
        ? [measure(numbers[0])]
        : [{ op: 'rows', label: '', format: 'number' }]
  const axis = date && date !== unit ? groupingFor(date.field, headers) : undefined
  if (axis?.period === 'value') axis.period = 'month'
  return {
    range,
    extend: !chosen || range.bottom >= sheet.rows.length - 1,
    rows: second ? [unit.field, second.field] : [unit.field],
    columns: axis,
    metrics,
    filters: [],
    excludeSummaries: true,
    carryLabels: false,
    groupTotals: !!second,
    rowTotals: true,
    columnTotals: true,
    order: 'label',
  }
}
