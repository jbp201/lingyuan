export type Value = string | boolean | number | null | Value[] | { [key: string]: Value }
export type Example = { args: Value[]; expect: Value }
export type Specification = { exportName: string; cases: Example[] }
export const limits = {
  cases: 6,
  args: 8,
  units: 4000,
  total: 12000,
  nodes: 256,
  depth: 8,
  milliseconds: 1500,
}
export const boundText =
  '最多 6 例，每例最多 8 个参数、4,000 字符，合计不超过 12,000 字符。每例限时 1.5 秒。'

// Keep direction controls visible in the local JSON review without
// changing the strings supplied to the function or the comparison.
export const displayJSON = (text: string) =>
  text.replace(
    /[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )

export const labels = {
  pending: '等待核对',
  match: '通过',
  mismatch: '不符',
  missing: '无此命名函数',
  load: '模块加载异常',
  threw: '函数抛错',
  empty: '没有返回值',
  invalid: '不是 JSON',
  large: '返回值超限',
  timeout: '超时',
  unavailable: '无法启动',
  changed: '快照已变化或不可用',
  stopped: '已停止',
  skipped: '未运行',
}
export type Verdict = keyof typeof labels
export type Outcome = { status: Verdict; actual?: string }
export type CaseReport = {
  path: string
  lease: string
  spec: Specification
  outcomes: Outcome[]
  files: number
  drafts: number
  thread?: string
}
export type Request = { spec: Specification; thread?: string; active?: () => boolean }

function valid(value: unknown, maxDepth: number) {
  let count = 0
  function check(v: unknown, depth: number): boolean {
    if (++count > limits.nodes || depth > maxDepth) return false
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return true
    if (typeof v === 'number')
      return Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))
    if (typeof v !== 'object') return false
    if (Array.isArray(v))
      return (
        v.length <= limits.nodes &&
        Object.keys(v).length === v.length &&
        v.every((item) => check(item, depth + 1))
      )
    return (
      Object.getPrototypeOf(v) === Object.prototype &&
      Object.values(v).every((item) => check(item, depth + 1))
    )
  }
  return check(value, 0)
}

export function specification(name: unknown, rows: unknown): Specification {
  if (
    typeof name !== 'string' ||
    name.length > 80 ||
    !/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name) ||
    ['default', '__proto__', 'constructor', 'prototype', '__esModule'].includes(name)
  )
    throw Error('请填写一个命名导出函数名，不支持默认导出或对象路径。')
  if (!Array.isArray(rows) || !rows.length || rows.length > limits.cases)
    throw Error('请保留 1 至 6 条用例。')
  let total = 0
  const cases = rows.map((item, i): Example => {
    const prefix = '第 ' + (i + 1) + ' 例'
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).length !== 2 ||
      !Object.hasOwn(item, 'args') ||
      !Object.hasOwn(item, 'expect') ||
      !Array.isArray(item.args) ||
      item.args.length > limits.args
    )
      throw Error(prefix + '需要参数数组和预期值。参数最多 8 个。')
    if (!valid(item.args, limits.depth + 1) || !valid(item.expect, limits.depth))
      throw Error(prefix + '过于复杂或含不受支持的值。请用普通 JSON，深度最多 8 层，节点最多 256 个。')
    const size = JSON.stringify(item.args).length + JSON.stringify(item.expect).length
    if (size > limits.units) throw Error(prefix + '超过 4,000 字符，请缩短后再核对。')
    total += size
    return { args: item.args, expect: item.expect }
  })
  if (total > limits.total) throw Error('所有用例合计超过 12,000 字符，请分次验证。')
  return { exportName: name, cases: structuredClone(cases) }
}

// Compare in the host. No expected value, comparator, or ability to claim
// success is provided to a tested module. Object order is insignificant.
function equal(a: Value, b: Value): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]))
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  )
}

export function judge(input: Example, wire: unknown): Outcome {
  if (
    typeof wire === 'string' &&
    ['threw', 'empty', 'missing', 'invalid', 'large', 'timeout', 'load', 'unavailable'].includes(wire)
  )
    return { status: wire as Verdict }
  if (!wire || typeof wire !== 'object' || !('value' in wire) || !valid(wire.value, limits.depth))
    return { status: 'invalid' }
  const actual = JSON.stringify(wire.value)
  if (actual.length > limits.units) return { status: 'large' }
  return { status: equal(wire.value as Value, input.expect) ? 'match' : 'mismatch', actual }
}

export function summary(outcomes: Outcome[]) {
  if (['missing', 'load', 'unavailable', 'changed'].includes(outcomes[0]?.status))
    return '本机用例 · ' + labels[outcomes[0].status]
  const passed = outcomes.filter((item) => item.status === 'match').length
  return '本机用例 · ' + passed + ' / ' + outcomes.length + ' 通过'
}

export function describe(outcomes: Outcome[]) {
  return [
    summary(outcomes),
    ...outcomes.map((item, i) => '第 ' + (i + 1) + ' 例 · ' + labels[item.status]),
  ].join('\n')
}
