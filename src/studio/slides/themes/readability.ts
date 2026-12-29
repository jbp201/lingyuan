import { printNumber, type ChartData } from '../data'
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
export function signedAxis(chart: ChartData, width: number, height: number) {
  if (chart.min >= 0 || chart.series.length !== 1 || chart.labels.length > 10) return chart
  const values = chart.series[0].values.filter((n) => n < 0)
  if (!values.length) return chart
  const widest = Math.max(...values.map((v) => em(printNumber(v, chart.percent))))
  const reserve = chart.kind === 'bars' ? (widest * 18 + 29) / (width - 289) : 42 / (height - 105)
  const ratio = Math.min(0.35, Math.max(0, reserve))
  const boundary = (Math.min(...values) - ratio * chart.max) / (1 - ratio)
  const min = Math.floor(boundary / chart.step) * chart.step
  return Number.isFinite(min) && min < chart.min ? { ...chart, min: Number(min.toPrecision(13)) } : chart
}
