import type { SlideLayout } from '../model'
import { delimited, readDelimited, splitTableRow, widthOf } from '../sheets/delimited'
import { percentNumber } from '../sheets/percent'
import { pipeBlock } from './markdown-grid'

export type DataLayout = 'bars' | 'columns' | 'line' | 'table'
export type Grid = { header: string[]; rows: string[][] }
export type Series = { name: string; values: number[] }
export type ChartData = {
  kind: Exclude<DataLayout, 'table'>
  source?: string
  category: string
  labels: string[]
  series: Series[]
  percent: boolean
  /** Includes zero. These same bounds are used in both PPTX and preview. */
  min: number
  max: number
  step: number
}
export const isData = (layout: SlideLayout): layout is DataLayout =>
  ['bars', 'columns', 'line', 'table'].includes(layout)

export const gridText = (grid: Grid) => delimited([grid.header, ...grid.rows], '\t').replace(/\r\n/g, '\n')
export function numeric(raw: string) {
  const text = raw.trim().normalize('NFKC').replace(/^−/, '-')
  const percent = text.endsWith('%')
  const clean = percent ? text.slice(0, -1).trim() : text
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(clean)) return null
  const decimal = clean.replaceAll(',', '')
  const value = percent ? percentNumber(decimal + '%') : Number(decimal)
  if (
    !Number.isFinite(value) ||
    Math.abs(value) > 1e50 ||
    (value === 0 && /[1-9]/.test(decimal.split(/e/i)[0]))
  )
    return null
  return { value, percent }
}
export function measureAxis(series: Series[]) {
  let low = 0,
    high = 0
  for (const s of series)
    for (const number of s.values) {
      low = Math.min(low, number)
      high = Math.max(high, number)
    }
  const delta = high - low
  const power = Math.max(1e-48, Math.pow(10, Math.floor(Math.log10((delta || 1) / 4))))
  const step = ([1, 2, 2.5, 5, 10].find((value) => value * power >= (delta || 1) / 5) || 10) * power
  const min = Math.floor(low / step) * step
  const max = delta ? Math.ceil(high / step) * step : 1
  return { min, max, step }
}
function legacy(lines: string[]): string[][] | undefined {
  const rows: string[][] = []
  for (const value of lines) {
    const match = value
      .trim()
      .replace(/^(?:[-*+•]\s+|\d+[.)、](?!\d)\s*)/, '')
      .match(/^(.+?)(?:\s*[:：]\s*|\s+)([+−-]?(?:[\d,.]+)(?:e[+-]?\d+)?\s*[%％]?)$/i)
    if (!match || !numeric(match[2])) return
    rows.push([match[1].trim(), match[2].trim()])
  }
  return rows
}

export function readGrid(body: string, chart = false): Grid {
  const lines = body.split(/\r?\n/).filter((line) => line.trim())
  if (!lines.length) throw new Error('先输入数据，第一行作为列名。')
  let matrix: string[][],
    noHeader = false
  // An embedded line break in the first header is a quoted TSV value.
  const tsv = lines[0].includes('\t') || /^"(?:[^"]|"")*"\t/u.test(body)
  if (tsv) matrix = readDelimited(body, '\t')
  else {
    const table = pipeBlock(body)
    if (table?.kind === 'problem') throw Error(table.reason + ' 请核对表头和分隔线。')
    if (table?.kind === 'code') throw Error('数据区不识别代码块。请只粘贴表头和数据行。')
    if (table) {
      if (table.context.length) throw Error('数据区只接受一份表格。请将其他说明放在副标题或讲稿中。')
      return table.grid
    }
    if (lines[0].includes('|')) matrix = lines.map(splitTableRow)
    else {
      const old = chart ? legacy(lines) : undefined
      noHeader = !!old
      matrix = old || readDelimited(body, lines[0].includes('，') ? '，' : undefined)
    }
  }
  matrix = matrix.filter((row) => row.some((c) => c.trim()))
  const width = widthOf(matrix)
  if (width < 2 || matrix.length < 1)
    throw new Error(
      chart
        ? '请填写“类别：数值”，也可以粘贴有列名的数据表。'
        : '表格至少需要两列，用制表符、逗号或竖线分隔。',
    )
  if (width > 60 || matrix.length > 1501)
    throw new Error('请先在工作簿中选取较小区域，一次最多 60 列、1,500 行数据。')
  const rows = matrix.map((row) => Array.from({ length: width }, (_, i) => row[i]?.trim() || ''))
  if (chart && !noHeader && !tsv && width === 2 && !/^(\||项目|类别|分组)/.test(lines[0]))
    noHeader = rows.every((row) => !!numeric(row[1]))
  const header = noHeader
    ? Array.from({ length: width }, (_, i) => (i === 0 ? '类别' : width === 2 ? '数值' : '系列 ' + i))
    : rows.shift()!
  if (!rows.length) throw new Error('请在列名下面至少添加一行数据。')
  return { header, rows }
}

export function toChart(grid: Grid, kind: ChartData['kind']): ChartData {
  if (grid.header.length < 2 || grid.header.length > 5)
    throw new Error('图表支持一列类别和 1 至 4 列数值。请选择较少的列或改用表格。')
  if (grid.rows.length < 1) throw new Error('没有可绘制的数据。')
  let percent: boolean | undefined
  const labels = grid.rows.map((row, i) => {
    if (!row[0]?.trim()) throw new Error('第 ' + (i + 1) + ' 条记录缺少类别名。')
    return row[0]
  })
  const series = grid.header.slice(1).map((name, index) => {
    if (!name) throw new Error('第 ' + (index + 2) + ' 列需要系列名称。')
    const values = grid.rows.map((row, i) => {
      const item = numeric(row[index + 1] || '')
      if (!item)
        throw new Error('第 ' + (i + 1) + ' 条记录的「' + name + '」不是有效数值，空值不会当成 0。')
      if (percent !== undefined && percent !== item.percent)
        throw new Error('百分比和普通数值无法共用同一坐标轴，请另建一张图。')
      percent = item.percent
      return item.value
    })
    return { name, values }
  })
  const axis = measureAxis(series)
  if (percent && axis.min === 0 && axis.max >= 0.6 && axis.max <= 1 && axis.step <= 0.25) {
    axis.max = 1
    axis.step = 0.2
  }
  return { kind, labels, category: grid.header[0], percent: !!percent, series, ...axis }
}
export type DataView =
  | { grid: Grid; chart?: ChartData; error?: undefined }
  | { error: string; grid?: undefined; chart?: undefined }
export function parseData(body: string, kind: DataLayout): DataView {
  try {
    const grid = readGrid(body, kind !== 'table')
    return kind === 'table' ? { grid } : { grid, chart: toChart(grid, kind) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '数据无法识别。' }
  }
}
export function printNumber(value: number, percent: boolean) {
  return String(Number((percent ? value * 100 : value).toPrecision(15))) + (percent ? '%' : '')
}
/** Match the value labels, data cache and embedded workbook. In particular
 * Excel's built-in two-place percent format rounds 82.625% to 82.63%. */
export function chartDecimals(chart: ChartData, axis = false) {
  const decimals = (value: number) => {
    const [mantissa, exponent = '0'] = printNumber(value, chart.percent).replace('%', '').split('e')
    return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent))
  }
  return axis
    ? decimals(chart.step)
    : chart.series.reduce((highest, s) => s.values.reduce((n, v) => Math.max(n, decimals(v)), highest), 0)
}
export function chartFormat(chart: ChartData, axis = false) {
  const places = chartDecimals(chart, axis)
  const code =
    places > 12 ? '0.0#############E+00' : places ? '0.0' + '#'.repeat(Math.max(3, places - 1)) : '0'
  return code + (chart.percent ? '%' : '')
}
export const safeRowCount = (kind: DataLayout, columns: number) =>
  kind === 'table'
    ? 7
    : kind === 'bars'
      ? Math.max(4, 10 - columns)
      : kind === 'columns'
        ? Math.max(6, 13 - columns)
        : 12

/** Split in both dimensions while keeping column headers and category IDs on each continuation. */
export function pageData(grid: Grid, layout: DataLayout): Grid[] {
  const columns = layout === 'table' ? 5 : 4
  const pages: Grid[] = []
  for (let x = 1; x < grid.header.length; x += columns) {
    const segment = (row: string[]) => [row[0], ...row.slice(x, x + columns)]
    const header = segment(grid.header)
    const limit = safeRowCount(layout, header.length)
    for (let y = 0; y < grid.rows.length; y += limit)
      pages.push({ header, rows: grid.rows.slice(y, y + limit).map(segment) })
  }
  return pages
}
