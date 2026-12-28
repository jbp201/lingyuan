import type { Workbook } from '../model'
import { columnName, widthOf } from './delimited'
import { calculator, displayCell } from './formula'
import { association, describe } from './stats'

export type Calculate = ReturnType<typeof calculator>
export type Scope = { first: number; last: number; excludeSummaries: boolean }
export function headers(book: Workbook): string[] {
  const rows = book.sheets[book.active].rows
  const seen = new Set<string>()
  return Array.from({ length: widthOf(rows) }, (_, i) => {
    const original = rows[0]?.[i]?.trim() || columnName(i)
    let next = original
    while (seen.has(next)) next += ' (' + columnName(i) + ')'
    seen.add(next)
    return next
  })
}

// Explicit labels only. A legitimate computed data row must never be dropped just for using SUM.
export function summaryRow(values: string[]) {
  const label = values.find((cell) => cell.trim())?.trim() || ''
  return /^(?:总?合计|本页小计|小计|总计|汇总|subtotal|total|grand\s+total)\s*[:：]?$/i.test(label)
}

export function defaultMetric(book: Workbook, evaluate: Calculate, current: number) {
  const rows = book.sheets[book.active].rows
  const sample = rows.slice(0, 30)
  const numeric = (col: number) => sample.some((_, i) => typeof evaluate(i, col).value === 'number')
  if (current < widthOf(sample) && numeric(current)) return current
  return Math.max(
    0,
    headers(book).findIndex((_, col) => numeric(col)),
  )
}

type Group = { label: string; n: number; sum: number; min: number; max: number }
export function analyze(
  book: Workbook,
  evaluate: Calculate,
  scope: Scope,
  column: number,
  second: number,
  key: number,
) {
  const sheet = book.sheets[book.active]
  const { rows } = sheet
  const numbers: number[] = []
  const pairs: [number, number][] = []
  const labels: string[] = []
  const groups = new Map<string, Group>()
  let blanks = 0,
    others = 0,
    summaries = 0
  for (let row = Math.max(1, Math.floor(scope.first)) - 1; row < Math.min(scope.last, rows.length); row++) {
    if (scope.excludeSummaries && summaryRow(rows[row])) {
      summaries++
      continue
    }
    const value = evaluate(row, column).value
    if (value === null || value === '') {
      blanks++
      continue
    }
    if (typeof value !== 'number') {
      others++
      continue
    }
    numbers.push(value)
    labels.push(displayCell(sheet, row, 0, evaluate(row, 0).value) || String(row + 1))
    if (second !== -1) {
      const other = evaluate(row, second).value
      if (typeof other === 'number') pairs.push([value, other])
    }
    if (key !== -1) {
      const label = displayCell(sheet, row, key, evaluate(row, key).value).trim() || '（未分组）'
      const item = groups.get(label) || { label, n: 0, sum: 0, min: value, max: value }
      item.n++
      item.sum += value
      item.min = Math.min(item.min, value)
      item.max = Math.max(item.max, value)
      groups.set(label, item)
    }
  }
  return {
    stats: describe(numbers),
    correlation: association(pairs),
    pairs,
    numbers,
    labels,
    blanks,
    others,
    summaries,
    groups: [...groups.values()],
  }
}

export function groupedRows(label: string, groups: Group[]): string[][] {
  return [
    [label, '样本数', '合计', '平均值', '最小值', '最大值'],
    ...groups.map((group) => [
      group.label.startsWith('=') ? "'" + group.label : group.label,
      String(group.n),
      String(group.sum),
      String(Number((group.sum / group.n).toPrecision(13))),
      String(group.min),
      String(group.max),
    ]),
  ]
}
