import type { Worksheet } from '../model'
import { address, maxCols, widthOf } from './delimited'
import type { PivotResult } from './pivot'
import type { PivotLayout } from './pivot-model'

interface Alignment {
  add: number[]
  remove: number[]
  previous: number[]
}

/** Match by row labels and composite headers. An inserted month must not
 * make every subsequent period (and the totals) look like changed values. */
function align(
  oldCount: number,
  newCount: number,
  oldStart: number,
  newStart: number,
  oldKey: (i: number) => string,
  newKey: (i: number) => string,
): Alignment {
  const lookup = new Map<string, { items: number[]; next: number }>()
  for (let i = oldStart; i < oldCount; i++) {
    const key = oldKey(i)
    const group = lookup.get(key) ?? { items: [], next: 0 }
    group.items.push(i)
    lookup.set(key, group)
  }
  const previous: number[] = []
  const add: number[] = []
  const used = new Set<number>()
  for (let i = newStart; i < newCount; i++) {
    const group = lookup.get(newKey(i))
    const match = group ? group.items[group.next++] : undefined
    if (match === undefined) add.push(i)
    else {
      previous[i] = match
      used.add(match)
    }
  }
  const remove: number[] = []
  for (let i = oldStart; i < oldCount; i++) if (!used.has(i)) remove.push(i)
  return { add, remove, previous }
}

function rowKey(rows: string[][], layout: PivotLayout, dimensions: number) {
  const subtotals = new Set(layout.subtotals)
  const headers = rows[0]?.slice(0, dimensions) ?? []
  return (i: number) =>
    JSON.stringify([
      headers,
      i === layout.totalRow ? 'total' : subtotals.has(i) ? 'subtotal' : 'detail',
      rows[i]?.slice(0, dimensions),
    ])
}

export function pivotChanges(old: Worksheet, next: PivotResult) {
  const pivot = old.pivot!
  const prior = pivot.recipe.rows.length
  const rows = align(
    old.rows.length,
    next.rows.length,
    1,
    1,
    rowKey(old.rows, pivot.layout, prior),
    rowKey(next.rows, next.layout, next.dimensions),
  )
  const columns = align(
    widthOf(old.rows),
    next.rows[0].length,
    prior,
    next.dimensions,
    (i) => old.rows[0]?.[i] ?? '',
    (i) => next.rows[0][i],
  )
  // Store only coordinates; the displayed text is paged directly from the
  // two immutable snapshots. No per-cell copies of whole workbooks.
  const values: number[] = []
  for (let r = 1; r < next.rows.length; r++) {
    const beforeRow = rows.previous[r]
    if (beforeRow === undefined) continue
    for (let c = next.dimensions; c < next.rows[r].length; c++) {
      const beforeColumn = columns.previous[c]
      if (beforeColumn === undefined) continue
      if (
        old.rows[beforeRow]?.[beforeColumn] !== next.rows[r][c] ||
        old.percentFormats?.[address(beforeRow, beforeColumn)] !== next.percentFormats?.[address(r, c)]
      )
        values.push(r * maxCols + c)
    }
  }
  return { rows, columns, values }
}
