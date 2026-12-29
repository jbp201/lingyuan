import type { Workbook } from '../model'
import { address, maxCells, maxCols, maxRows } from './delimited'
import { rawAtom } from './formula'
import { percentLiteral } from './percent'
import { bucketOrder, caption, metricTitle, textCell, type Bucket } from './pivot-fields'
import { allPeriods, readDetails, type Detail, type Reading } from './pivot-data'
import type { Operation, PivotLayout, PivotRecipe } from './pivot-model'

/** Decimal accumulation prevents a cancelled money amount (0.1+0.2-0.3)
 * from becoming a tiny nonzero denominator. BigInts never enter the workbook. */
type Decimal = { units: bigint; scale: number }
const powers = [1n]
function power(n: number) {
  while (powers.length <= n) powers.push(powers[powers.length - 1] * 10n)
  return powers[n]
}
function decimal(n: number): Decimal {
  const [base, exp = '0'] = n.toString().split('e')
  const dot = base.indexOf('.')
  return {
    units: BigInt(base.replace('.', '')),
    scale: (dot === -1 ? 0 : base.length - dot - 1) - Number(exp),
  }
}
function accumulate(total: Decimal, part: Decimal) {
  if (!part.units) return
  if (total.scale < part.scale) {
    total.units *= power(part.scale - total.scale)
    total.scale = part.scale
  }
  total.units += part.units * power(total.scale - part.scale)
}
function asNumber(value: Decimal) {
  const result = Number(value.units.toString() + 'e' + -value.scale)
  if (!Number.isFinite(result)) throw new Error('合计超过数值范围，请缩小数据范围或更换统计单位。')
  return result
}

interface State {
  n: number
  min: number
  max: number
  sum: Decimal
  target: Decimal
}
const initial = (): State => ({
  n: 0,
  min: Infinity,
  max: -Infinity,
  sum: { units: 0n, scale: 0 },
  target: { units: 0n, scale: 0 },
})
function prepare(value: Reading, op: Operation) {
  if (typeof value === 'string') return null
  const n = typeof value === 'number' ? value : value.value
  return {
    n,
    sum: op === 'sum' || op === 'average' || op === 'ratio' ? decimal(n) : undefined,
    target: typeof value === 'object' ? decimal(value.target) : undefined,
  }
}
type Sample = ReturnType<typeof prepare>
function add(states: State[], values: Sample[]) {
  for (let i = 0; i < states.length; i++) {
    const item = values[i]
    if (!item) continue
    const state = states[i]
    state.n++
    state.min = Math.min(state.min, item.n)
    state.max = Math.max(state.max, item.n)
    if (item.sum) accumulate(state.sum, item.sum)
    if (item.target) accumulate(state.target, item.target)
  }
}
function valueOf(state: State | undefined, op: Operation): number | null {
  if (!state) return null
  if (op === 'count' || op === 'rows') return state.n
  if (!state.n) return null
  switch (op) {
    case 'sum':
      return asNumber(state.sum)
    case 'average':
      return asNumber(state.sum) / state.n
    case 'min':
      return state.min
    case 'max':
      return state.max
    case 'ratio':
      return state.target.units ? asNumber(state.sum) / asNumber(state.target) : null
  }
}

function numberCell(value: number) {
  if (!Number.isFinite(value)) throw new Error('结果超出数值范围，请检查明细。')
  const canonical = Number(value.toPrecision(15))
  const text = String(canonical)
  if (rawAtom(text) === canonical) return text
  const shorter = text.replace(/^(-?)0\./, '$1.')
  if (rawAtom(shorter) === canonical) return shorter
  // Preserve the grid's existing 15-digit identifier/text distinction.
  const digits = String(Math.abs(Number(canonical.toExponential().split('e')[1]))).length
  const compact = canonical.toExponential(14 - digits)
  if (Math.abs(value) >= 1e15 && Number(compact) !== value)
    throw new Error('金额或计数超过工作簿的 15 位有效数字，请换算单位后再汇总。')
  if (typeof rawAtom(compact) !== 'number') throw new Error('无法将结果安全写为数值，请调整统计单位。')
  return compact
}

export type PivotBand = { type: 'detail' | 'subtotal' | 'total'; keys: Bucket[] }
export type PivotSlot = { period: Bucket; metric: number }
type Series = PivotBand & { cells: Map<string, State[]> }
interface Parent {
  line: Series
  children: Map<string, Series>
}
const series = (keys: Bucket[], type: PivotBand['type']): Series => ({ type, keys, cells: new Map() })

function shape(height: number, width: number) {
  if (width > maxCols)
    throw new Error(
      '当前设置需要 ' +
        width.toLocaleString('zh-CN') +
        ' 列，上限为 ' +
        maxCols +
        ' 列。请筛选部分分类、按季汇总或减少指标。',
    )
  if (height > maxRows) throw new Error('结果超过 1 万行，请减少分组或关闭小计。')
  if (height * width > maxCells) throw new Error('报表将超过 25 万格，请先筛选数据或减少指标。')
}

export function buildPivot(book: Workbook, index: number, recipe: PivotRecipe) {
  const data = readDetails(book, index, recipe)
  const { details, counts } = data
  if (!details.length) {
    const reason = counts.filtered
      ? '当前筛选没有匹配的明细，请调整或移除筛选。'
      : '范围内只有空白或汇总行，请检查表头和数据范围。'
    throw new Error(reason)
  }
  const grouped = recipe.rows.length > 1
  const dimensions = recipe.rows.length
  const names = recipe.metrics.map(metricTitle)
  if (new Set(names).size !== names.length)
    throw new Error('多个指标使用了相同的显示名，请为它们分别命名。')
  const periods = new Map<string, Bucket>()
  const parents = new Map<string, Parent>()
  const total = series([], 'total')
  let detailsCount = 0
  // Determine the concrete shape before allocating cells. Arbitrarily many
  // category labels cannot create a full sourceRows x sourceRows matrix.
  for (const record of details) {
    periods.set(record.period.id, record.period)
    const [first, second] = record.labels
    let group = parents.get(first.id)
    if (!group) {
      group = { line: series([first], grouped ? 'subtotal' : 'detail'), children: new Map() }
      parents.set(first.id, group)
      if (!grouped) detailsCount++
    }
    if (grouped && !group.children.has(second.id)) {
      group.children.set(second.id, series([first, second], 'detail'))
      detailsCount++
    }
  }
  const withTotal = !!recipe.columns && recipe.rowTotals
  const rowCount =
    1 + detailsCount + (grouped && recipe.groupTotals ? parents.size : 0) + Number(recipe.columnTotals)
  const colCount = dimensions + (periods.size + Number(withTotal)) * names.length
  shape(rowCount, colCount)
  const ordered = [...periods.values()].sort(bucketOrder)
  if (withTotal) ordered.push(allPeriods)
  const slots = ordered.flatMap((period) =>
    recipe.metrics.map((_, metric): PivotSlot => ({ period, metric })),
  )
  const recordValues = (line: Series, id: string, samples: Sample[]) => {
    let values = line.cells.get(id)
    if (!values) {
      values = recipe.metrics.map(initial)
      line.cells.set(id, values)
    }
    add(values, samples)
  }
  for (const detail of details) {
    const [first, second] = detail.labels
    const parent = parents.get(first.id)!
    const targets = [parent.line, total]
    if (grouped) targets.push(parent.children.get(second.id)!)
    const samples = detail.values.map((value, i) => prepare(value, recipe.metrics[i].op))
    for (const line of targets) {
      recordValues(line, detail.period.id, samples)
      if (recipe.columns) recordValues(line, allPeriods.id, samples)
    }
  }
  const compare = (left: Series, right: Series) => {
    if (recipe.order === 'source') return 0
    if (recipe.order === 'ascending' || recipe.order === 'descending') {
      const a = valueOf(left.cells.get(allPeriods.id)?.[0], recipe.metrics[0].op)
      const b = valueOf(right.cells.get(allPeriods.id)?.[0], recipe.metrics[0].op)
      if (a === null && b !== null) return 1
      if (b === null && a !== null) return -1
      if (a !== null && b !== null && a !== b) return recipe.order === 'ascending' ? a - b : b - a
    }
    return bucketOrder(left.keys.at(-1)!, right.keys.at(-1)!)
  }
  const lines: Series[] = []
  for (const group of [...parents.values()].sort((a, b) => compare(a.line, b.line))) {
    if (grouped) lines.push(...[...group.children.values()].sort(compare))
    if (!grouped || recipe.groupTotals) lines.push(group.line)
  }
  if (recipe.columnTotals) lines.push(total)
  const layout: PivotLayout = { subtotals: [] }
  if (withTotal) layout.totalColumn = colCount - names.length
  const numericFormats = recipe.metrics.map((metric, i) => {
    if (metric.op === 'count' || metric.op === 'rows') return false
    return (
      metric.format === 'percent' ||
      (metric.format === 'auto' &&
        (metric.op === 'ratio' ||
          (data.metrics[i].used > 0 && data.metrics[i].used === data.metrics[i].percent)))
    )
  })
  const used = new Set<string>()
  const label = (text: string) => {
    let candidate = text
    for (let n = 2; used.has(candidate); n++) candidate = text + ' (' + n + ')'
    used.add(candidate)
    return textCell(candidate)
  }
  const header = [
    ...recipe.rows.map((field) =>
      label(data.headers.find((h) => h.field.column === field.column)?.caption ?? caption(field)),
    ),
    ...slots.map((slot) => label((recipe.columns ? slot.period.label + ' · ' : '') + names[slot.metric])),
  ]
  const rows = [header]
  const percentFormats: Record<string, string> = {}
  let zeroDenominators = 0
  const bands: PivotBand[] = []
  for (const line of lines) {
    const row = rows.length
    const values = line.keys.map((key) => textCell(key.label))
    if (line.type === 'subtotal') {
      layout.subtotals.push(row)
      values.push('小计')
    }
    if (line.type === 'total') {
      layout.totalRow = row
      values.push('总计')
      if (grouped) values.push('')
    }
    for (const { period, metric } of slots) {
      const op = recipe.metrics[metric].op
      const state = line.cells.get(period.id)?.[metric]
      const value = valueOf(state, op)
      if (value === null) {
        if (op === 'ratio' && state?.n) zeroDenominators++
        values.push('')
      } else if (numericFormats[metric]) {
        if (!Number.isFinite(value)) throw new Error('百分比结果溢出，请核对分母。')
        percentFormats[address(row, values.length)] = '0.00%'
        values.push(percentLiteral(value))
      } else values.push(numberCell(value))
    }
    rows.push(values)
    bands.push({ type: line.type, keys: line.keys })
  }
  return {
    ...data,
    book,
    sourceIndex: index,
    recipe,
    rows,
    bands,
    slots,
    names,
    dimensions,
    numericFormats,
    layout,
    zeroDenominators,
    percentFormats: Object.keys(percentFormats).length ? percentFormats : undefined,
  }
}
export type PivotResult = ReturnType<typeof buildPivot>

/** Drill-down uses the exact scored records and typed keys, not rendered names. */
export function cellDetails(result: PivotResult, row: number, column: number): Detail[] {
  const band = result.bands[row - 1],
    slot = result.slots[column - result.dimensions]
  if (!band || !slot) return []
  return result.details.filter(
    (record) =>
      (slot.period.id === allPeriods.id || record.period.id === slot.period.id) &&
      band.keys.every((key, i) => key.id === record.labels[i].id),
  )
}
