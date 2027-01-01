import { address, columnIndex, columnName, maxCols, maxRows, parseAddress, writeCells } from './delimited'
import { displayCell, rawAtom, snapshotCell } from './formula'
import type { Calculate } from './analysis'
import type { Worksheet } from '../model'

export type Range = { top: number; left: number; bottom: number; right: number }
export function rectangle(row: number, col: number, endY = row, endX = col): Range {
  return {
    top: Math.min(row, endY),
    left: Math.min(col, endX),
    bottom: Math.max(row, endY),
    right: Math.max(col, endX),
  }
}
export function rangeName(r: Range): string {
  const first = address(r.top, r.left),
    last = address(r.bottom, r.right)
  return first === last ? first : first + ':' + last
}
export function cellsIn(r: Range) {
  return (r.bottom - r.top + 1) * (r.right - r.left + 1)
}
export function parseRange(input: string): Range | null {
  const names = input.replaceAll('：', ':').split(':')
  if (names.length > 2) return null
  const start = parseAddress(names[0]),
    last = parseAddress(names[1] ?? names[0])
  if (!start || !last) return null
  const r = rectangle(...start, ...last)
  return r.bottom >= maxRows || r.right >= maxCols ? null : r
}

/** Move relative A1 references, leaving absolute anchors, quoted strings, sheet names and function names intact. */
export function offsetFormula(input: string, dy: number, dx: number): string {
  if (!input.startsWith('=')) return input
  return input.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'!|(?<![\p{L}\p{N}_.$])(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)(?![\p{L}\p{N}_.$]|\s*[!(])/gu,
    (literal, keepX, letters, keepY, digits) => {
      if (!letters) return literal
      const x = columnIndex(letters) + (keepX ? 0 : dx)
      const y = Number(digits) + (keepY ? 0 : dy)
      if (x < 0 || x >= maxCols || y < 1 || y > maxRows) throw new Error('填充后的引用超出工作表范围。')
      return keepX + columnName(x) + keepY + y
    },
  )
}

export function rangeData(
  r: Range,
  sheet: Worksheet,
  evaluate: Calculate,
  mode: 'source' | 'display' | 'values',
): string[][] {
  if (cellsIn(r) > 50000) throw new Error('一次区域操作最多 5 万格，请缩小选择范围。')
  return Array.from({ length: r.bottom - r.top + 1 }, (_, y) =>
    Array.from({ length: r.right - r.left + 1 }, (_, x) => {
      const row = r.top + y,
        col = r.left + x
      if (mode === 'source') return sheet.rows[row]?.[col] ?? ''
      const value = evaluate(row, col).value
      return mode === 'display' ? displayCell(sheet, row, col, value) : snapshotCell(sheet, row, col, value)
    }),
  )
}
export type RangeAction = 'down' | 'right' | 'trim' | 'values' | 'clear'
export function transformed(rows: string[][], action: RangeAction) {
  return rows.map((row, y) =>
    row.map((cell, x) => {
      switch (action) {
        case 'down':
          return offsetFormula(rows[0][x], y, 0)
        case 'right':
          return offsetFormula(row[0], 0, x)
        case 'clear':
          return ''
        case 'trim':
          return cell.startsWith('=') ? cell : cell.trim()
        case 'values':
          return cell.startsWith('=') || cell.startsWith("'") ? "'" + cell : cell
      }
    }),
  )
}

export function editRange(sheet: Worksheet, r: Range, cells: string[][], action: RangeAction) {
  const next = writeCells(sheet, r.top, r.left, transformed(cells, action))
  const source = sheet.percentFormats
  if (!source || (action !== 'down' && action !== 'right')) return next
  const formats = { ...source }
  for (let row = r.top; row <= r.bottom; row++) {
    for (let col = r.left; col <= r.right; col++) {
      const format = source[address(action === 'down' ? r.top : row, action === 'right' ? r.left : col)]
      const target = address(row, col)
      if (format) formats[target] = format
      else delete formats[target]
    }
  }
  return { ...next, percentFormats: formats }
}

/** Map addresses when rows/columns move. Omit cells removed from the destination. */
export function remapPercentFormats(
  sheet: Worksheet,
  destination: (row: number, col: number) => [number, number] | undefined,
) {
  if (!sheet.percentFormats) return
  const formats: Record<string, string> = {}
  for (const [from, format] of Object.entries(sheet.percentFormats)) {
    const at = parseAddress(from)
    const to = at && destination(...at)
    if (to) formats[address(...to)] = format
  }
  return Object.keys(formats).length ? formats : undefined
}

export type SortMode = 'original' | 'ascending' | 'descending'
export function sortedOrder(
  rows: string[][],
  column: number,
  mode: SortMode,
  firstHeader: boolean,
  unique: boolean,
) {
  const copy = rows.map((_, i) => i).slice(firstHeader ? 1 : 0)
  const sign = mode === 'ascending' ? 1 : -1
  if (mode !== 'original') {
    const keys = rows.map((row) => rawAtom(row[column] ?? ''))
    copy.sort((a, b) => {
      const left = rows[a][column] ?? '',
        right = rows[b][column] ?? ''
      if (!left || !right) return left ? -1 : right ? 1 : 0
      const n = keys[a],
        m = keys[b]
      return (
        sign *
        (typeof n === 'number' && typeof m === 'number'
          ? n - m
          : left.localeCompare(right, 'zh-CN', { numeric: true }))
      )
    })
  }
  const seen = new Set<string>()
  const selected = unique
    ? copy.filter((row) => {
        const key = JSON.stringify(rows[row])
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    : copy
  if (firstHeader && rows[0]) selected.unshift(0)
  return selected
}

export function sortedSheet(
  name: string,
  sheet: Worksheet,
  r: Range,
  values: string[][],
  order: number[],
): Worksheet {
  const destinations = new Map(order.map((from, to) => [r.top + from, to]))
  const percentFormats = remapPercentFormats(sheet, (row, col) => {
    const to = destinations.get(row)
    if (to !== undefined && col >= r.left && col <= r.right) return [to, col - r.left]
  })
  return {
    name,
    rows: transformed(
      order.map((row) => values[row]),
      'values',
    ),
    percentFormats,
  }
}
