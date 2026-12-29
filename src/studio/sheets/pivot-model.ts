import { maxCols, maxRows } from './delimited'
import type { Range } from './ranges'

export const periods = ['value', 'month', 'quarter', 'year'] as const
export type Period = (typeof periods)[number]
export const operations = ['sum', 'average', 'min', 'max', 'count', 'rows', 'ratio'] as const
export type Operation = (typeof operations)[number]
export const sortModes = ['source', 'label', 'descending', 'ascending'] as const
export const formats = ['auto', 'number', 'percent'] as const
export const maxMetrics = 6,
  maxFilters = 4

/** Persist column position and original heading. A reordered unique heading
 * can be rebound, while missing or ambiguous fields require explicit repair. */
export type PivotField = { column: number; header: string }
export type PivotAxis = { field: PivotField; period: Period; yearField?: PivotField }
export type PivotMetric = {
  op: Operation
  field?: PivotField
  denominator?: PivotField
  label: string
  format: (typeof formats)[number]
}
export type PivotFilter = PivotAxis & { mode: 'include' | 'exclude'; keys: string[] }
export type PivotRecipe = {
  range: Range
  extend: boolean
  rows: PivotField[]
  columns?: PivotAxis
  metrics: PivotMetric[]
  filters: PivotFilter[]
  excludeSummaries: boolean
  carryLabels: boolean
  groupTotals: boolean
  rowTotals: boolean
  columnTotals: boolean
  order: (typeof sortModes)[number]
}
export type PivotLayout = {
  subtotals: number[]
  totalRow?: number
  totalColumn?: number
}
export type PivotDefinition = {
  version: 1
  sourceId: string
  sourceName: string
  dependencies: string[]
  recipe: PivotRecipe
  layout: PivotLayout
  builtAt: number
  records: number
  stale?: boolean
  modified?: boolean
}

type Bag = Record<string, unknown>
const object = (value: unknown): value is Bag =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const number = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < max
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max
const oneOf = (value: unknown, choices: readonly string[]) =>
  typeof value === 'string' && choices.includes(value)
export const validSheetId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)

export function validRecipe(data: unknown): data is PivotRecipe {
  if (!object(data) || !object(data.range)) return false
  const { top, left, bottom, right } = data.range
  if (
    !number(top, maxRows) ||
    !number(bottom, maxRows) ||
    !number(left, maxCols) ||
    !number(right, maxCols) ||
    top >= bottom ||
    left > right
  )
    return false
  const field = (v: unknown): v is PivotField =>
    object(v) && number(v.column, maxCols) && v.column >= left && v.column <= right && text(v.header, 32767)
  const axis = (v: unknown) =>
    object(v) &&
    field(v.field) &&
    oneOf(v.period, periods) &&
    (v.yearField === undefined ||
      (v.period !== 'value' && field(v.yearField) && v.yearField.column !== v.field.column))
  if (
    !Array.isArray(data.rows) ||
    !data.rows.length ||
    data.rows.length > 2 ||
    !data.rows.every(field) ||
    new Set(data.rows.map((f) => f.column)).size !== data.rows.length
  )
    return false
  if (
    data.columns !== undefined &&
    (!axis(data.columns) || !object(data.columns) || !field(data.columns.field))
  )
    return false
  const col = object(data.columns) && field(data.columns.field) ? data.columns.field.column : undefined
  if (data.rows.some((f) => f.column === col)) return false
  if (!Array.isArray(data.metrics) || !data.metrics.length || data.metrics.length > maxMetrics) return false
  for (const m of data.metrics) {
    if (!object(m) || !oneOf(m.op, operations) || !oneOf(m.format, formats) || !text(m.label, 80))
      return false
    if (m.op === 'rows' ? m.field !== undefined : !field(m.field)) return false
    if (m.op === 'ratio' ? !field(m.denominator) : m.denominator !== undefined) return false
  }
  if (!Array.isArray(data.filters) || data.filters.length > maxFilters) return false
  for (const f of data.filters) {
    if (
      !object(f) ||
      !axis(f) ||
      !oneOf(f.mode, ['include', 'exclude']) ||
      !Array.isArray(f.keys) ||
      f.keys.length > maxRows ||
      !f.keys.every((key) => text(key, 65536)) ||
      new Set(f.keys).size !== f.keys.length
    )
      return false
  }
  return (
    oneOf(data.order, sortModes) &&
    ['extend', 'excludeSummaries', 'carryLabels', 'groupTotals', 'rowTotals', 'columnTotals'].every(
      (key) => typeof data[key] === 'boolean',
    )
  )
}

/** Missing source sheets are allowed: the snapshot stays readable and can
 * be rebound explicitly. Reject invalid data before importing any work. */
export function validPivot(data: unknown, owner: unknown): data is PivotDefinition {
  if (
    !object(data) ||
    data.version !== 1 ||
    !validSheetId(owner) ||
    !validSheetId(data.sourceId) ||
    data.sourceId === owner ||
    !text(data.sourceName, 31) ||
    !data.sourceName.length ||
    !Array.isArray(data.dependencies) ||
    !data.dependencies.length ||
    data.dependencies.length > 48 ||
    !data.dependencies.includes(data.sourceId) ||
    data.dependencies.includes(owner) ||
    !data.dependencies.every(validSheetId) ||
    new Set(data.dependencies).size !== data.dependencies.length ||
    !validRecipe(data.recipe) ||
    !number(data.records, maxRows) ||
    !data.records ||
    !number(data.builtAt, 8640000000000001) ||
    (data.stale !== undefined && typeof data.stale !== 'boolean') ||
    (data.modified !== undefined && typeof data.modified !== 'boolean')
  )
    return false
  const layout = data.layout
  return (
    object(layout) &&
    Array.isArray(layout.subtotals) &&
    layout.subtotals.length <= maxRows &&
    layout.subtotals.every((n) => number(n, maxRows) && n > 0) &&
    new Set(layout.subtotals).size === layout.subtotals.length &&
    (layout.totalRow === undefined || (number(layout.totalRow, maxRows) && layout.totalRow > 0)) &&
    (layout.totalColumn === undefined || (number(layout.totalColumn, maxCols) && layout.totalColumn > 0))
  )
}

/** Older clients can edit an ordinary worksheet without knowing it carries
 * a report. Keep its cells, but protect it like any other manual edit. */
export function matchesPivotLayout(pivot: PivotDefinition, rows: unknown[]) {
  const { recipe, layout } = pivot
  if (rows.length < 2 || !Array.isArray(rows[0])) return false
  const width = rows[0].length
  const slots = (width - recipe.rows.length) / recipe.metrics.length
  if (!Number.isInteger(slots) || slots < 1 || (!recipe.columns && slots !== 1)) return false
  const right = !!recipe.columns && recipe.rowTotals
  if (right && slots < 2) return false
  if (layout.totalColumn !== (right ? width - recipe.metrics.length : undefined)) return false
  if (layout.totalRow !== (recipe.columnTotals ? rows.length - 1 : undefined)) return false
  if (!!layout.subtotals.length !== (recipe.rows.length === 2 && recipe.groupTotals)) return false
  if (layout.subtotals.some((n) => n >= (layout.totalRow ?? rows.length))) return false
  return rows.every(
    (row) =>
      Array.isArray(row) &&
      row.length === width &&
      row.every((value) => typeof value === 'string' && !value.startsWith('=')),
  )
}
