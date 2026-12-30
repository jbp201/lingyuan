import { chartDecimals, printNumber, type ChartData } from './data'
import { abbreviate, em, typeSize } from './typography'
import { hasDesign } from './themes/catalog'

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const maxWidth = (strings: string[]) => Math.max(1, ...strings.map(em))

export const columnGap = 56
export const overlap = -8
export function cluster(space: number, count: number, modern: boolean) {
  const width = modern
    ? space / (count + columnGap / 100 - ((count - 1) * overlap) / 100)
    : (space * 0.68 * 0.88) / count
  const stride = modern ? width * (1 - overlap / 100) : (space * 0.68) / count
  return { width, shift: (index: number) => (index - (count - 1) / 2) * stride }
}

/** Values are already in chart units. Match a native 0.0### label without
 * rounding any extra digits retained in the chart's numeric cache. */
function label(value: number, percent: boolean, places: number) {
  const text = printNumber(value, percent)
  if (!places || /[eE.]/.test(text)) return text
  return text.replace(/%?$/, (end) => '.0' + end)
}

/** One measuring pass for the projection preview, Office plot area, and
 * PDF. Keep classic layout dimensions for decks using the original themes. */
export function plotFrame(c: ChartData, width: number, height: number, theme: string) {
  const modern = hasDesign(theme)
  const side = c.kind === 'bars'
  const decimals = chartDecimals(c)
  const axisDecimals = chartDecimals(c, true)
  const single = c.series.length === 1
  const sparse = single
    ? c.labels.length <= 10
    : modern && c.kind !== 'line' && c.labels.length * c.series.length <= 12
  const values = sparse ? c.series.map((s) => s.values.map((v) => label(v, c.percent, decimals))) : []
  const ticks = Array.from({ length: Math.min(21, Math.round((c.max - c.min) / c.step) + 1) }, (_, i) => {
    const n = c.min + i * c.step
    const value = Math.abs(n) < c.step * 0.00001 ? 0 : n
    return { value, text: label(value, c.percent, axisDecimals) }
  })
  const category = maxWidth(c.labels),
    unit = maxWidth(values.flat()),
    axis = maxWidth(ticks.map((t) => t.text))
  const top = modern ? 64 : 57,
    bottom = height - (modern ? 39 : 48)
  const left = modern
    ? side
      ? clamp(category * 19 + 23, 65, width * 0.32)
      : clamp(axis * 17 + 20, 65, width * 0.21)
    : side
      ? 207
      : 118
  const end = modern
    ? side
      ? clamp(Math.max(unit * 19 + 18, axis * 9 + 10), 39, width * 0.24)
      : 23
    : side
      ? 82
      : 47
  const right = width - end
  const space = (side ? bottom - top : right - left) / c.labels.length
  const maxCategory = side ? left - 19 : space - 10
  const catSize = modern
    ? typeSize(clamp(Math.min(maxCategory / category, side ? space * 0.66 : 19), 14, 19))
    : Math.min(21, Math.max(14, space * 0.55))
  const band = cluster(space, c.series.length, modern)
  const valueSpace = side ? end - 12 : (single ? space : band.width) - 8
  const labels = sparse && (single || (side ? band.width >= 23 : valueSpace >= unit * 16))
  const valueSize = modern ? typeSize(clamp(valueSpace / unit, 14, 19)) : 18
  const legendLimit = (width / c.series.length - 62) / 18
  const names = c.series.map((s) => abbreviate(s.name, legendLimit))
  const sizes = names.map((t) => 32 + em(t) * 18)
  const total = sizes.reduce((n, v) => n + v, 0)
  const gap = clamp((width - total - 12) / Math.max(1, sizes.length - 1), 0, 36)
  let x = (width - total - gap * (sizes.length - 1)) / 2
  const legends = sizes.map((w, i) => {
    const left = modern ? x : (i * width) / c.series.length + 10
    x += w + gap
    return { x: left, w, text: names[i] }
  })
  const limit = modern ? maxCategory / catSize : side ? 8.8 : Math.max(1, (space - 24) / catSize)
  const tooLong = category > limit + 0.001
  const busyLegend = c.series.some((s, i) => s.name !== names[i])
  const busyValues =
    modern &&
    ((labels && unit * valueSize > valueSpace + 0.1) ||
      axis * 16 > (side ? (right - left) / Math.max(1, ticks.length - 1) - 6 : left - 12))
  return {
    left,
    right,
    top,
    bottom,
    catSize,
    band,
    valueSize,
    labels,
    values,
    ticks,
    legends,
    limit,
    tooLong,
    busyLegend,
    busyValues,
  }
}
