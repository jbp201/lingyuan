import { printNumber, readGrid, toChart, type ChartData, type Grid } from '../slides/data'
import { personalColumn } from '../slides/defense/sources'
import {
  circle,
  label,
  line,
  measure,
  rect,
  words,
  wrap,
  type Chart,
  type Matrix,
  type Paint,
} from './drawing'
import { isData, type Block, type Palette } from './model'

export function matrix(
  grid: Grid,
  x: number,
  y: number,
  w: number,
  size: number,
  palette: Palette,
): Matrix {
  const data = [grid.header, ...grid.rows]
  if (data.length > 19 || data[0].length > 8)
    throw new Error('表格最多 18 行数据、8 列。请选较小的数据区域。')
  const padding = 0.55 * size,
    step = size * 1.42
  const desired = grid.header.map((_, j) => Math.max(...data.map((r) => measure(r[j], size))) + padding * 2)
  const demand = desired.reduce((a, b) => a + b, 0)
  const spare = (w - demand) / desired.length
  const weights = desired.map((length) => Math.sqrt(Math.min(length, w)))
  const weight = weights.reduce((a, b) => a + b, 0)
  const widths = desired.map((d, i) => (spare >= 0 ? d + spare : (w * weights[i]) / weight))
  const heights: number[] = [],
    parts: Paint[] = []
  let top = y
  data.forEach((row, i) => {
    const cells = row.map((text, j) => {
      const width = widths[j] - 2 * padding
      const lines = wrap(text, width, size, 3)
      if (width < size * 1.2 || lines.length > 3 || lines.some((s) => measure(s, size) > width))
        throw new Error(`表格第 ${i + 1} 行、第 ${j + 1} 列放不下。请改用通栏、缩短单元格或减少列数。`)
      if (/^[+−-]?[\d.]+[%％]?$/.test(text) && lines.length > 1)
        throw new Error(`第 ${i + 1} 行的数值需要换行，请改用通栏或减少列数。`)
      return lines
    })
    const h = Math.max(1, ...cells.map((cell) => cell.length)) * step + size * 0.86
    heights.push(h)
    parts.push(rect(x, top, w, h, i === 0 ? palette.dark : i % 2 ? '#FFFFFF' : palette.light))
    let left = x
    cells.forEach((lines, j) => {
      if (lines.length)
        parts.push(
          words(
            lines,
            left + padding,
            top + (h - lines.length * step) / 2,
            widths[j] - padding * 2,
            size,
            step,
            i === 0 ? '#FFFFFF' : palette.ink,
            !j || !i,
            j ? 'center' : 'left',
          ),
        )
      left += widths[j]
    })
    top += h
  })
  parts.push(rect(x, top - size * 0.07, w, size * 0.07, palette.dark))
  return { kind: 'table', grid, x, y, w, h: top - y, parts, widths, heights, size }
}

const badLabels = () => new Error('图表标签较密。请改用通栏、增加图高、减少类别或缩短系列名。')
function plot(
  data: ChartData,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  palette: Palette,
): Chart {
  const { series, min, max, step, kind, percent, labels } = data
  const side = kind === 'bars',
    count = labels.length
  const values = series.flatMap((s) => s.values)
  if (count > 16) throw new Error('每图最多 16 个类别，请缩小数据范围。')
  if (kind === 'line' && count < 2) throw new Error('折线图至少需要两个类别，单个类别可使用柱状图。')
  if (values.some((n) => Math.abs(n) > 1e12 || (!!n && Math.abs(n) < 1e-9)))
    throw new Error('数值数量级过大或过小。请先换算为便于阅读的单位并注明。')
  const format = (n: number) => printNumber(n, percent)
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => {
    const n = min + i * step
    return Math.abs(n) < step * 1e-6 ? 0 : n
  })
  const widest = (texts: string[]) => Math.max(...texts.map((s) => measure(s, size)))
  const axisWidth = widest(ticks.map(format)),
    catWidth = widest(labels),
    valueWidth = widest(values.map(format))
  const legend = series.map((s) => size * 1.4 + measure(s.name, size))
  const legendGap = size * 1.5
  const legendWidth = legend.reduce((a, b) => a + b, 0) + legendGap * (series.length - 1)
  if (legendWidth > w || widest([data.category]) > w) throw badLabels()
  if (
    series.some((s) => s.name.includes('\n')) ||
    labels.some((s) => s.includes('\n')) ||
    data.category.includes('\n')
  )
    throw badLabels()
  const parts: Paint[] = [rect(x, y, w, h, '#FFFFFF')]
  let left = x + (w - legendWidth) / 2
  for (const [n, s] of series.entries()) {
    parts.push(
      rect(left, y + size * 0.72, size * 0.86, size * 0.7, palette.series[n]),
      label(s.name, left + size * 1.4, y + size * 1.05, legend[n] - size * 1.4, size, palette.ink, true),
    )
    left += legend[n] + legendGap
  }
  const valueLabels = series.length === 1 && count <= 10
  const edge = (valueLabels ? valueWidth : 0) + size * 0.5
  const top = y + size * 3.2 + (!side && valueLabels ? size * 1.4 : 0)
  const bottom =
    y + h - size * (data.category ? 4.1 : 2.1) - (!side && min < 0 && valueLabels ? size * 1.4 : 0)
  const start = x + (side ? catWidth + size + (min < 0 ? edge : axisWidth * 0.5) : axisWidth + size)
  const end = x + w - (side ? Math.max(axisWidth / 2, edge) : size * 0.4)
  if (top + size * 5 > bottom || start + size * 7 > end) throw badLabels()
  const stride = (side ? bottom - top : end - start) / count
  const slot = (stride * 0.7) / series.length
  const tickSpace = (side ? end - start : bottom - top) / Math.max(1, ticks.length - 1)
  if (
    side
      ? stride < size * 1.45 || tickSpace < axisWidth + size * 0.45
      : stride < Math.max(catWidth, valueLabels ? valueWidth : 0) + size * 0.35 || tickSpace < size * 1.4
  )
    throw badLabels()
  if (kind !== 'line' && slot < size * 0.4) throw badLabels()
  const sx = (v: number) => start + ((v - min) / (max - min)) * (end - start)
  const sy = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top)
  for (const tick of ticks) {
    const color = tick ? palette.rule : palette.muted,
      weight = size * (tick ? 0.047 : 0.078)
    if (side)
      parts.push(
        line(sx(tick), top, sx(tick), bottom, color, weight),
        label(
          format(tick),
          sx(tick) - axisWidth / 2,
          bottom + size,
          axisWidth,
          size,
          palette.muted,
          false,
          'center',
        ),
      )
    else
      parts.push(
        line(start, sy(tick), end, sy(tick), color, weight),
        label(format(tick), x, sy(tick), axisWidth, size, palette.muted, false, 'right'),
      )
  }
  for (const [i, text] of labels.entries()) {
    const mid = stride * (i + 0.5)
    if (side) parts.push(label(text, x, top + mid, catWidth, size, palette.ink, false, 'right'))
    else
      parts.push(
        label(
          text,
          start + i * stride,
          y + h - size * (data.category ? 3 : 1),
          stride,
          size,
          palette.ink,
          false,
          'center',
        ),
      )
  }
  if (data.category) parts.push(label(data.category, x, y + h - size, w, size, palette.ink, true, 'center'))
  series.forEach((s, j) => {
    const color = palette.series[j]
    s.values.forEach((value, i) => {
      const mid = stride * (i + 0.5)
      const pos = mid - stride * 0.35 + slot * (j + 0.055)
      if (kind === 'line') {
        if (i)
          parts.push(
            line(start + mid - stride, sy(s.values[i - 1]), start + mid, sy(value), color, 0.18 * size),
          )
        parts.push(circle(start + mid, sy(value), size * 0.52, color))
      } else if (value !== 0) {
        if (side)
          parts.push(
            rect(Math.min(sx(0), sx(value)), top + pos, Math.abs(sx(value) - sx(0)), slot * 0.89, color),
          )
        else
          parts.push(
            rect(start + pos, Math.min(sy(0), sy(value)), slot * 0.89, Math.abs(sy(value) - sy(0)), color),
          )
      }
      if (!valueLabels) return
      if (side)
        parts.push(
          label(
            format(value),
            sx(value) + (value < 0 ? -edge : 0.4 * size),
            top + mid,
            valueWidth,
            size,
            palette.ink,
            true,
            value < 0 ? 'right' : 'left',
          ),
        )
      else
        parts.push(
          label(
            format(value),
            start + i * stride,
            sy(value) + (value < 0 ? 1 : -1) * size * 1.05,
            stride,
            size,
            palette.ink,
            true,
            'center',
          ),
        )
    })
  })
  return { kind: 'chart', x, y, w, h, parts, data, size, valueLabels }
}
export function dataPart(
  block: Block,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  palette: Palette,
  warn: (s: string) => void,
) {
  const kind = block.kind
  if (!isData(kind)) throw new Error('请选择图表类型。')
  // The first row is always a header, including numeric headings such as years.
  const grid = readGrid(block.body)
  if (grid.header.some(personalColumn)) warn('有列名可能涉及个人信息，请核对图表和公开范围。')
  if (grid.rows.some((row) => row.some((v) => /^#(REF!|N\/A|DIV\/0!|VALUE!|NAME\?|NUM!)/.test(v))))
    warn('表内有公式错误标记，请核对原始数值。')
  if (kind === 'table') return matrix(grid, x, y, w, size, palette)
  if (new Set(grid.header.filter(Boolean)).size !== grid.header.filter(Boolean).length)
    throw new Error('图表列名有重复，请明确区分类别和各数值系列。')
  const chart = toChart(grid, kind)
  if (
    chart.series.some((s) =>
      s.values.some((value) => Number(value.toPrecision(10)) !== Number(value.toPrecision(15))),
    )
  )
    warn('图上数字按约 10 位有效数字显示，需保留全部原值时请改用表格。')
  if (new Set(chart.labels).size !== chart.labels.length) warn('图表有同名类别，请核对所选范围。')
  return plot(chart, x, y, w, h, size, palette)
}
