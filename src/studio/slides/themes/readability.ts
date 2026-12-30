import type { ChartData } from '../data'
import { plotFrame } from '../chart-geometry'
import { em, fitText, typeSize, type Piece } from '../typography'
import { hasDesign } from './catalog'

/** Unit and magnitude remain two editable runs of the same text object.
 * Only unambiguous numeric suffixes qualify; never split a label or a code. */
export function unitRun(piece: Piece, theme: string) {
  if (
    !hasDesign(theme) ||
    piece.role !== 'value' ||
    !piece.value ||
    !piece.size ||
    piece.size < 36 ||
    piece.rows?.length !== 1 ||
    piece.clipped
  )
    return
  const m = piece.value.match(
    /^([+\-−]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)([ 　]*(?:[%％]|元|万元|亿元|人|人次|台|场|条|家|所|门|项|件|次|组|分钟|分|秒|小时|天|周|月|年|倍|份|页|种|个百分点|ms|km|kg|MB|GB))$/u,
  )
  return m ? { number: m[1], unit: m[2], px: typeSize(piece.size * 0.64) } : undefined
}

type Measure = ReturnType<typeof fitText>
const connector = /[与及和或从至把让将在]$/
const counter =
  /^(?:个|件|项|人|名|本|次|页|天|周|月|年|份|台|元|万元|倍|种|场|家|所|位|分|小时|分钟|个百分点)/
const figure = /[+\-−]?\d+(?:\.\d+)?(?:[%％])?$/

function score(lines: string[]) {
  let value = 0
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i],
      b = lines[i + 1]
    if (connector.test(a)) value += 1
    if (figure.test(a) && counter.test(b)) value += 4
    if (em(b) < 1.7) value += 3
  }
  return value
}

/** Only soft line breaks change. Preserve a unit beside its number or a
 * conjunction beside the phrase it introduces, even in narrow mastheads. */
export function titleFit(value: string, width: number, height: number, initial: Measure): Measure {
  if (initial.clipped || initial.rows.length < 2 || initial.rows.length > 5 || value.includes('\n'))
    return initial
  // In a narrow title rail, a comparison reads as a subject and two
  // complete observations. Keep the change verb with its destination.
  if (initial.rows.length >= 3 && width < 470) {
    const pair = value.match(
      /^(.{2,15}?)((?:从|由)[^，。]{1,26}?)((?:上升|下降|下滑|提高|提升|增加|降低|减少|增长|缩短|延长|升|降|增|减|涨|跌)(?:到|至)[^，。]{1,26})$/u,
    )
    if (pair && /\d/.test(pair[2]) && /\d/.test(pair[3])) {
      const rows = pair.slice(1).map((s) => s.trim())
      const size = typeSize(
        Math.min(initial.size, width / (Math.max(...rows.map(em)) + 0.45), height / (3 * 1.27)),
      )
      if (size >= Math.max(32, initial.size * 0.72)) return { ...initial, rows, size }
    }
  }
  let best = initial
  let penalty = score(best.rows)
  if (!penalty) return best
  for (const ratio of [1, 0.94, 0.88, 0.82]) {
    const next = ratio === 1 ? initial : fitText(value, width, height, initial.size * ratio)
    if (next.clipped || next.size < 32 || next.rows.length > initial.rows.length) continue
    const rows = next.rows.slice()
    for (let i = rows.length - 2; i >= 0; i--) {
      const part = rows[i],
        after = rows[i + 1]
      const shift = part.match(counter.test(after) ? figure : connector)?.[0]
      if (!shift || part.length === shift.length) continue
      // A proposed break must represent the original sequence of characters.
      const expanded = [shift + after, shift + ' ' + after, shift + '　' + after].find((v) =>
        value.includes(v),
      )
      const before = part.slice(0, -shift.length).trimEnd()
      if (!expanded || em(before) < 1.7 || em(expanded) * next.size > width - next.size * 0.25) continue
      rows[i] = before
      rows[i + 1] = expanded
    }
    const result = score(rows)
    if (result < penalty) {
      best = { ...next, rows }
      penalty = result
      if (!result) break
    }
  }
  return best
}

/** Leave room between out-of-bar labels and category names. All three
 * renderers receive the same axis window; plotted values stay untouched. */
export function signedAxis(chart: ChartData, width: number, height: number, theme = 'journal') {
  if (chart.min >= 0 || chart.kind === 'line') return chart
  const frame = plotFrame(chart, width, height, theme)
  if (!frame.labels) return chart
  const values = chart.series.flatMap((s) => s.values.filter((n) => n < 0))
  if (!values.length) return chart
  const widest = Math.max(...frame.values.flat().map(em))
  const reserve =
    chart.kind === 'bars'
      ? (widest * frame.valueSize + 29) / (frame.right - frame.left)
      : 42 / (frame.bottom - frame.top)
  const ratio = Math.min(0.35, Math.max(0, reserve))
  const boundary = (Math.min(...values) - ratio * chart.max) / (1 - ratio)
  const min = Math.floor(boundary / chart.step) * chart.step
  return Number.isFinite(min) && min < chart.min ? { ...chart, min: Number(min.toPrecision(13)) } : chart
}
