import { fail } from './syntax'

type Operation = (...args: number[]) => number
type Scalar = Readonly<{ min: number; max: number; compute: Operation }>
const rule = (min: number, compute: Operation, max = min): Scalar => ({ min, max, compute })

export function power(base: number, exponent: number) {
  if (base === 0 && exponent === 0) fail('#NUM!', '零的零次方不能作为有效的 Excel 数值')
  if (base === 0 && exponent < 0) fail('#DIV/0!', '零不能取负次方')
  return base ** exponent
}

function tangent(x: number) {
  // A rounded PI()/2 is not an exact pole in binary floating point. Do
  // not cache a huge spurious slope, even through an IFERROR fallback
  // that a different evaluator could later recalculate inconsistently.
  const precision = Math.min(1e-8, Number.EPSILON * Math.max(1, Math.abs(x)))
  if (Math.abs(Math.cos(x)) <= precision)
    fail('#LIMIT!', 'TAN 的角度在或极接近 90° 的奇数倍，无法可靠计算，请核对角度和单位')
  return Math.tan(x)
}

function direction(x: number, y: number) {
  if (x === 0 && y === 0) fail('#DIV/0!', 'ATAN2(x,y) 的两个坐标不能同时为零')
  // Excel orders x before y and includes the negative x-axis as +PI().
  if (y === 0) return x < 0 ? Math.PI : 0
  return Math.atan2(y, x)
}

function unit(name: string, n: number) {
  return Math.abs(n) <= 1 ? n : fail('#NUM!', name + ' 需要 -1 到 1 之间的数，含两端')
}
function positive(name: string, n: number) {
  return n > 0 ? n : fail('#NUM!', name + ' 的真数必须大于零')
}
function logarithm(value: number, base = 10) {
  positive('LOG', value)
  if (base <= 0) fail('#NUM!', 'LOG 的底数必须大于零')
  if (base === 1) fail('#DIV/0!', 'LOG 的底数不能是 1')
  if (base === 10) return Math.log10(value)
  if (base === 2) return Math.log2(value)
  return Math.log(value) / Math.log(base)
}

// One closed, case-normalized list for the calculator, agent, generated
// sheet checks and portable Excel formulas. No user-selected JS property.
const functions = new Map<string, Scalar>([
  ['PI', rule(0, () => Math.PI)],
  ['RADIANS', rule(1, (x) => x * (Math.PI / 180))],
  ['DEGREES', rule(1, (x) => x * (180 / Math.PI))],
  ['SIN', rule(1, Math.sin)],
  ['COS', rule(1, Math.cos)],
  ['TAN', rule(1, tangent)],
  ['ASIN', rule(1, (x) => Math.asin(unit('ASIN', x)))],
  ['ACOS', rule(1, (x) => Math.acos(unit('ACOS', x)))],
  ['ATAN', rule(1, Math.atan)],
  ['ATAN2', rule(2, direction)],
  ['LN', rule(1, (x) => Math.log(positive('LN', x)))],
  ['LOG', rule(1, logarithm, 2)],
  ['LOG10', rule(1, (x) => Math.log10(positive('LOG10', x)))],
  ['EXP', rule(1, Math.exp)],
  ['SQRT', rule(1, (x) => (x < 0 ? fail('#NUM!', 'SQRT 的参数不能小于零') : Math.sqrt(x)))],
  ['POWER', rule(2, power)],
])

export function scientific(fn: string) {
  return functions.get(fn)
}
export function argumentIssue(fn: string, count: number) {
  const spec = scientific(fn)
  if (!spec || (count >= spec.min && count <= spec.max)) return
  if (fn === 'PI') return 'PI() 不接受参数'
  if (fn === 'ATAN2') return 'ATAN2(x,y) 需要两个坐标，横坐标 x 在前，纵坐标 y 在后'
  if (fn === 'LOG') return 'LOG(数值,底数) 需要 1 或 2 个参数，省略底数按 10 计算'
  return fn + ' 需要 ' + spec.min + ' 个参数'
}
