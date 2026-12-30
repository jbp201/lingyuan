import type { Workbook, Worksheet } from '../model'
import { calculator, displayCell, type Result } from './formula'
import { emptyRecord } from './empty-record'
import { summaryRow, type Calculate } from './analysis'
import {
  blankBucket,
  bucket,
  bucketOrder,
  caption,
  cellError,
  distinctBuckets,
  isPercent,
  pivotHeaders,
  recipeFields,
  type Bucket,
} from './pivot-fields'
import { validRecipe, type PivotAxis, type PivotMetric, type PivotRecipe } from './pivot-model'

export const allPeriods: Bucket = { id: '*', label: '合计' }
export type Skipped = 'blank' | 'error' | 'text'
export type Reading = number | { value: number; target: number } | Skipped
export type Detail = {
  row: number
  labels: Bucket[]
  period: Bucket
  originalPeriod: string
  values: Reading[]
  carried: boolean
}
export type SourceCounts = {
  scanned: number
  blanks: number
  summaries: number
  filtered: number
  periods: number
  noYear: number
  labels: number
  carried: number
}
export type MetricCounts = Record<Skipped, number> & { used: number; percent: number }

function reader(book: Workbook, index: number) {
  const sheet = book.sheets[index]
  if (!sheet || sheet.pivot) throw new Error('请选择普通明细表。需要使用另一张报表时，请先转成普通表。')
  const dependencies = new Set<number>([index])
  let visits = 0,
    problem = ''
  const evaluate = calculator(book, (source) => {
    dependencies.add(source)
    if (book.sheets[source].pivot)
      problem =
        '明细公式引用了报表「' + book.sheets[source].name + '」。请先将引用的结果转为普通表，避免循环刷新。'
    else if (++visits > 3_000_000)
      problem = '所选字段的公式计算量较大，请缩小范围或将复杂公式复制为数值后再试。'
    if (problem) throw new Error(problem)
  })
  const calculate: Calculate = (row, column) => {
    const result = evaluate(row, column, index)
    if (problem) throw new Error(problem)
    return result
  }
  return { sheet, calculate, dependencies }
}

function numeric(result: Result): number | Skipped {
  if (cellError(result)) return 'error'
  if (result.value === null || (typeof result.value === 'string' && !result.value.trim())) return 'blank'
  return typeof result.value === 'number' && Number.isFinite(result.value) ? result.value : 'text'
}
function measure(metric: PivotMetric, get: (column: number) => Result): Reading {
  if (metric.op === 'rows') return 1
  const amount = numeric(get(metric.field!.column))
  if (metric.op !== 'ratio') return amount
  const target = numeric(get(metric.denominator!.column))
  if (amount === 'error' || target === 'error') return 'error'
  if (amount === 'blank' || target === 'blank') return 'blank'
  return typeof amount === 'number' && typeof target === 'number' ? { value: amount, target } : 'text'
}

type Visit = {
  row: number
  labels: Bucket[]
  carried: boolean
  get: (column: number) => Result
  axis: (key: PivotAxis) => Bucket
}

// All scans, including the filter picker, agree about blanks, totals and
// merged-style repeated headings. Never carry metric values or dates.
function walk(sheet: Worksheet, calculate: Calculate, recipe: PivotRecipe, visit: (item: Visit) => void) {
  const { range, extend } = recipe
  const end = Math.min(sheet.rows.length - 1, extend ? Infinity : range.bottom)
  const counts: SourceCounts = {
    scanned: 0,
    blanks: 0,
    summaries: 0,
    filtered: 0,
    periods: 0,
    noYear: 0,
    labels: 0,
    carried: 0,
  }
  let previous: Bucket[] = []
  for (let row = range.top + 1; row <= end; row++) {
    counts.scanned++
    const raw = (sheet.rows[row] ?? []).slice(range.left, range.right + 1)
    if (!raw.some((value) => value.trim()) || emptyRecord(raw, (x) => calculate(row, range.left + x))) {
      counts.blanks++
      previous = []
      continue
    }
    const cells = new Map<number, Result>()
    const get = (col: number) => {
      if (!cells.has(col)) cells.set(col, calculate(row, col))
      return cells.get(col)!
    }
    const summary =
      summaryRow(raw) ||
      recipe.rows.some((field) => {
        if (field.column < 0) return false
        const value = get(field.column).value
        return typeof value === 'string' && summaryRow([value])
      })
    if (summary) {
      previous = []
      if (recipe.excludeSummaries) {
        counts.summaries++
        continue
      }
    }
    let carried = false
    const labels: Bucket[] = []
    for (const [i, field] of recipe.rows.entries()) {
      let value = field.column < 0 ? blankBucket : bucket(sheet, row, field, 'value', get(field.column))
      if (
        recipe.carryLabels &&
        !summary &&
        value.issue === 'empty' &&
        previous[i] &&
        !previous[i].issue &&
        (i === 0 || labels[0].id === previous[0]?.id)
      ) {
        value = previous[i]
        carried = true
      }
      labels.push(value)
    }
    previous = summary ? [] : labels
    const axis = ({ field, period, yearField }: PivotAxis) => {
      const dimension = recipe.rows.findIndex((f) => f.column === field.column)
      if (period === 'value' && dimension >= 0) return labels[dimension]
      return bucket(
        sheet,
        row,
        field,
        period,
        get(field.column),
        yearField ? get(yearField.column) : undefined,
      )
    }
    visit({ row, labels, carried, get, axis })
  }
  return { counts, end }
}

export function filterValues(book: Workbook, index: number, recipe: PivotRecipe, field: PivotAxis) {
  if (field.field.column < 0 || (field.yearField && field.yearField.column < 0))
    throw new Error('请先选择有效的筛选字段和年份。')
  const { sheet, calculate } = reader(book, index)
  const values = new Map<string, Bucket & { count: number }>()
  walk(sheet, calculate, recipe, (item) => {
    const value = item.axis(field)
    const prior = values.get(value.id)
    if (prior) prior.count++
    else values.set(value.id, { ...value, count: 1 })
  })
  return distinctBuckets([...values.values()]).sort(bucketOrder)
}

export function readDetails(book: Workbook, index: number, recipe: PivotRecipe) {
  const { sheet, calculate, dependencies } = reader(book, index)
  const fields = recipeFields(recipe)
  const unbound = fields.find((f) => f.column < 0)
  if (unbound) throw new Error('请重新指定缺少或重名的字段「' + caption(unbound) + '」。')
  const axes = [...recipe.rows, ...(recipe.columns ? [recipe.columns.field] : [])]
  if (new Set(axes.map((f) => f.column)).size !== axes.length)
    throw new Error('行分组和列分组需要选择不同的字段。')
  if (!validRecipe(recipe)) throw new Error('字段或范围不完整，请核对报表设置。')
  const headers = pivotHeaders(sheet, recipe.range, calculate, index)
  if (fields.some((f) => headers.find((h) => h.field.column === f.column)?.field.header !== f.header))
    throw new Error('明细表头发生变化，请重新核对所选字段。')
  if (recipe.range.top >= sheet.rows.length - 1) throw new Error('范围首行作为表头，至少还需要一行明细。')
  const details: Detail[] = []
  const filters = recipe.filters.map((item) => ({ ...item, selected: new Set(item.keys) }))
  const metrics: MetricCounts[] = recipe.metrics.map(() => ({
    used: 0,
    percent: 0,
    blank: 0,
    error: 0,
    text: 0,
  }))
  let filtered = 0,
    invalidDates = 0,
    missingYears = 0,
    missingLabels = 0,
    filled = 0
  const { counts, end } = walk(sheet, calculate, recipe, (item) => {
    if (filters.some((f) => f.selected.has(item.axis(f).id) !== (f.mode === 'include'))) {
      filtered++
      return
    }
    const period = recipe.columns ? item.axis(recipe.columns) : allPeriods
    if (period.issue === 'date') invalidDates++
    if (/^[mq]:-/.test(period.id)) missingYears++
    if (item.labels.some((value) => value.issue) || period.issue === 'empty' || period.issue === 'error')
      missingLabels++
    if (item.carried) filled++
    const values = recipe.metrics.map((metric, i) => {
      const value = measure(metric, item.get)
      const stats = metrics[i]
      if (typeof value === 'string') stats[value]++
      else {
        stats.used++
        if (metric.field && isPercent(sheet, item.row, metric.field.column)) stats.percent++
      }
      return value
    })
    const originalPeriod = recipe.columns
      ? [recipe.columns.yearField, recipe.columns.field]
          .flatMap((field) =>
            field ? [displayCell(sheet, item.row, field.column, item.get(field.column).value)] : [],
          )
          .filter(Boolean)
          .join(' · ')
      : ''
    details.push({
      row: item.row,
      labels: item.labels,
      period,
      originalPeriod,
      values,
      carried: item.carried,
    })
  })
  counts.filtered = filtered
  counts.periods = invalidDates
  counts.noYear = missingYears
  counts.labels = missingLabels
  counts.carried = filled
  const names = (read: (record: Detail) => Bucket) => {
    const unique = new Map<string, Bucket>()
    for (const detail of details) {
      const value = read(detail)
      if (!unique.has(value.id)) unique.set(value.id, value)
    }
    return new Map(distinctBuckets([...unique.values()]).map((item) => [item.id, item]))
  }
  const rowNames = recipe.rows.map((_, i) => names((record) => record.labels[i]))
  const periodNames = recipe.columns ? names((record) => record.period) : undefined
  for (const detail of details) {
    detail.labels = detail.labels.map((value, i) => rowNames[i].get(value.id)!)
    if (periodNames) detail.period = periodNames.get(detail.period.id)!
  }
  return { dependencies: [...dependencies], headers, details, metrics, counts, end }
}
