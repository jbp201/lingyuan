import type { Presentation } from './model'
export interface Axis {
  low: number
  high: number
  step: number
  ticks: { value: number; label: string }[]
  fraction: (n: number) => number
}
function bound(raw: string, percent: boolean) {
  const text = raw.normalize('NFKC').trim().replace(/^−/, '-')
  if (!text) return
  const number = percent ? text.replace(/%$/, '') : text
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(number) ||
    !Number.isFinite(Number(number)) ||
    Math.abs(Number(number)) > 1e50
  )
    throw Error('坐标范围请填写有效数字。百分比按图中数值填写，如 50 表示 50%。')
  return Number(number)
}
function printed(value: number, digits: number) {
  if (value === 0) return '0'
  if (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-4) {
    const [m, e] = value.toExponential(Math.max(2, Math.min(12, digits))).split('e')
    return String(Number(m)) + 'e' + Number(e)
  }
  return String(Number(value.toFixed(Math.min(15, Math.max(0, digits)))))
}
export function dataLabel(value: number, percent: boolean, digits: Presentation['decimals']) {
  if (digits === 'auto') return String(Number(value.toPrecision(6))) + (percent ? '%' : '')
  const fixed = value.toFixed(Number(digits))
  return (
    (value !== 0 && Number(fixed) === 0 ? String(Number(value.toPrecision(3))) : fixed) +
    (percent ? '%' : '')
  )
}
function nice(v: number) {
  const factor = Math.pow(10, Math.floor(Math.log10(v)))
  return factor * ([1, 2, 2.5, 5, 10].find((f) => f * factor >= v * (1 - 1e-12)) || 10)
}
/** Axis limits never conceal a data point. Bar lengths always start at zero. */
export function scale(
  values: number[],
  percent: boolean,
  zero: boolean,
  minimum = '',
  maximum = '',
  target = 5,
): Axis {
  if (!values.length) throw Error('没有可确定坐标范围的数值。')
  let min = Infinity,
    max = -Infinity
  for (const v of values) {
    if (!Number.isFinite(v)) throw Error('存在无法表示的数值。')
    min = Math.min(min, v)
    max = Math.max(max, v)
  }
  const from = bound(minimum, percent),
    to = bound(maximum, percent)
  if (from !== undefined && to !== undefined && from >= to) throw Error('数值轴上限必须高于下限。')
  const tolerance = (n: number) => Math.abs(n) * Number.EPSILON * 4
  if (
    (from !== undefined && from - min > tolerance(min)) ||
    (to !== undefined && max - to > tolerance(max))
  )
    throw Error('坐标范围会截去实际数值，请扩大范围或清空上下限。')
  if (zero && ((from ?? 0) > 0 || (to ?? 0) < 0)) throw Error('当前图型或设置要求数值轴包含零点。')
  const extent = max - min
  let low = min,
    high = max
  if (zero) {
    low = Math.min(min, 0)
    high = Math.max(max, 0)
  }
  if (low === high) {
    if (min === 0) {
      low = zero ? 0 : -1
      high = 1
    } else {
      const pad = Math.abs(min) * 0.1
      low -= pad
      high += pad
    }
  } else if (!zero) {
    low -= extent * 0.055
    high += extent * 0.055
  }
  if (min >= 0 && max > 0) low = Math.max(0, low)
  if (max <= 0 && min < 0) high = Math.min(0, high)
  const boundedPercent = percent && min >= 0 && max <= 100
  if (boundedPercent && extent >= 65) {
    low = 0
    high = 100
  }
  if (from !== undefined) low = Math.min(from, min)
  if (to !== undefined) high = Math.max(to, max)
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1
    if (to === undefined) high += pad
    else low -= pad
  }
  const step = nice((high - low) / target)
  if (!Number.isFinite(step) || step <= 0 || Math.max(Math.abs(low), Math.abs(high)) / step > 1e13)
    throw Error('相对原值，数据变化过小。请换算为差值或扩大坐标范围。')
  if (from === undefined) low = Math.min(Math.floor(low / step + 1e-11) * step, min)
  if (to === undefined) high = Math.max(Math.ceil(high / step - 1e-11) * step, max)
  if (to === undefined && boundedPercent && low < 100) high = Math.min(100, high)
  if (Object.is(low, -0)) low = 0
  if (Object.is(high, -0)) high = 0
  const start = Math.ceil(low / step - 1e-9)
  const positions: number[] = []
  for (let n = 0; n < 40; n++) {
    const v = (start + n) * step
    if (v > high + step * 1e-8) break
    if (v >= low - step * 1e-8) positions.push(v)
  }
  if (positions.length < 2) positions.splice(0, positions.length, low, high)
  const decimals = Math.max(0, -Math.floor(Math.log10(step))) + 1
  let strings = positions.map((v) => printed(v, decimals))
  if (new Set(strings).size !== positions.length)
    strings = positions.map((v) => String(Number(v.toPrecision(15))))
  if (new Set(strings).size !== positions.length) throw Error('无法区分相邻刻度，请调整坐标范围。')
  const ticks = positions.map((value, i) => ({ value, label: strings[i] + (percent ? '%' : '') }))
  return { low, high, step, ticks, fraction: (n) => Math.max(0, Math.min(1, (n - low) / (high - low))) }
}
