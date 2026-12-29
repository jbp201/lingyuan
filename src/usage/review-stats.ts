import type { Observation } from './review-billing'
import { dateKey } from '../planner/dates'

export type Distribution = { count: number; sum: number; median?: number; p90?: number }
export const p90Minimum = 10

/** Median averages the central pair for even samples. P90 is the closest
 * observed value whose empirical cumulative proportion is at least 90%. */
export function distribution(raw: Array<number | undefined>): Distribution {
  const values = raw
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b)
  const count = values.length
  const mid = Math.floor(count / 2)
  return {
    count,
    sum: values.reduce((a, b) => a + b, 0),
    median: !count
      ? undefined
      : count % 2
        ? values[mid]
        : values[mid - 1] + (values[mid] - values[mid - 1]) / 2,
    p90: count >= p90Minimum ? values[Math.ceil(count * 0.9) - 1] : undefined,
  }
}
export type Stats = {
  count: number
  noUsage: number
  time: Distribution
  input: Distribution
  output: Distribution
  charge: Distribution
  cache: {
    hits: number
    tokens: number
    denominator: number
    missing: number
    invalid: number
    share?: number
    partial: boolean
  }
}
export function describe(rows: Observation[]): Stats {
  let hits = 0,
    tokens = 0,
    denominator = 0,
    invalid = 0,
    partial = false
  for (const r of rows) {
    if (r.cacheInvalid) {
      invalid++
      continue
    }
    if (r.input === undefined) continue
    denominator += r.input
    if (r.cached !== undefined) {
      hits++
      tokens += r.cached
    } else partial = true
  }
  return {
    count: rows.length,
    noUsage: rows.filter((row) => row.noUsage).length,
    time: distribution(rows.map((r) => r.duration)),
    input: distribution(rows.map((r) => r.input)),
    output: distribution(rows.map((r) => r.output)),
    charge: distribution(rows.map((r) => r.quota)),
    cache: {
      hits,
      tokens,
      denominator,
      invalid,
      missing: rows.length - hits - invalid,
      share: hits && denominator ? tokens / denominator : undefined,
      partial,
    },
  }
}

export function groupBy(rows: Observation[], key: (row: Observation) => string) {
  const groups = new Map<string, Observation[]>()
  for (const row of rows) {
    const id = key(row)
    const bucket = groups.get(id)
    if (bucket) bucket.push(row)
    else groups.set(id, [row])
  }
  return groups
}
export type Group = { name: string; rows: Observation[]; stats: Stats }
export function byGroup(rows: Observation[]): Group[] {
  return Array.from(
    groupBy(rows, (r) => r.group),
    ([name, list]) => ({ name, rows: list, stats: describe(list) }),
  ).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}
export function options(rows: Observation[], field: 'task' | 'model' | 'project') {
  return Array.from(
    groupBy(rows, (r) => r[field]),
    ([key, list]) => ({
      key,
      label: field === 'project' ? list[0].projectName : key,
      count: list.length,
    }),
  ).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
}
export type ProjectUse = {
  key: string
  name: string
  count: number
  groups: number
  frequent: string[]
  frequency: number
}
export function projectsFor(rows: Observation[]): ProjectUse[] {
  const uses = Array.from(
    groupBy(rows, (r) => r.project),
    ([key, list]) => {
      const groups = groupBy(list, (r) => r.group)
      const frequency = Math.max(...Array.from(groups.values(), (g) => g.length))
      return {
        key,
        name: list[0].projectName,
        count: list.length,
        groups: groups.size,
        frequency,
        frequent: Array.from(groups.keys())
          .filter((name) => groups.get(name)!.length === frequency)
          .sort(),
      }
    },
  )
  return uses.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

// Format tier labels once. The same pair of labels is reused for each of
// up to 1,600 retained receipts and while changing project or group.
function bands(edges: number[]) {
  const format = (n: number) => n.toLocaleString('zh-CN')
  const labels = edges.map((edge, i) => format((edges[i - 1] ?? 0) + 1) + '–' + format(edge))
  labels.push(format(edges[edges.length - 1] + 1) + ' 及以上')
  return (value: number) => {
    const index = edges.findIndex((edge) => value <= edge)
    return labels[index < 0 ? edges.length : index]
  }
}
export const inputBand = bands([512, 2048, 8192, 32768, 131072])
export const outputBand = bands([128, 512, 2048, 8192, 32768])
function keyFor(row: Observation) {
  if (!row.duration || !row.input || !row.output || row.cacheInvalid || !row.receiptModel) return
  const input = inputBand(row.input),
    output = outputBand(row.output)
  const cache = row.cached ? '有缓存读入' : '缓存为 0 或未报'
  // A charge lookup must not change the local comparison population.
  return {
    key: JSON.stringify([row.model, row.receiptModel, row.task, input, output, cache]),
    task: row.task,
    input,
    output,
    cache,
    receiptModel: row.receiptModel,
  }
}
export type Cohort = NonNullable<ReturnType<typeof keyFor>> & { left: Group; right: Group }
export type Pair = {
  left: Group
  right: Group
  cohorts: Cohort[]
  leftEligible: number
  rightEligible: number
  leftShared: number
  rightShared: number
}
export function compareGroups(left: Group, right: Group): Pair {
  const cells = new Map<
    string,
    NonNullable<ReturnType<typeof keyFor>> & { left: Observation[]; right: Observation[] }
  >()
  function collect(side: 'left' | 'right', rows: Observation[]) {
    let eligible = 0
    for (const row of rows) {
      const info = keyFor(row)
      if (!info) continue
      const cell = cells.get(info.key) ?? { ...info, left: [], right: [] }
      cell[side].push(row)
      cells.set(info.key, cell)
      eligible++
    }
    return eligible
  }
  const leftEligible = collect('left', left.rows),
    rightEligible = collect('right', right.rows)
  let leftShared = 0,
    rightShared = 0
  const cohorts: Cohort[] = []
  if (left.name !== right.name)
    for (const cell of cells.values()) {
      if (!cell.left.length || !cell.right.length) continue
      leftShared += cell.left.length
      rightShared += cell.right.length
      cohorts.push({
        ...cell,
        left: { name: left.name, rows: cell.left, stats: describe(cell.left) },
        right: { name: right.name, rows: cell.right, stats: describe(cell.right) },
      })
    }
  const support = (item: Cohort) => Math.min(item.left.rows.length, item.right.rows.length)
  cohorts.sort(
    (a, b) =>
      support(b) - support(a) ||
      b.left.rows.length + b.right.rows.length - (a.left.rows.length + a.right.rows.length) ||
      a.key.localeCompare(b.key, 'zh-CN'),
  )
  return { left, right, leftEligible, rightEligible, leftShared, rightShared, cohorts }
}

export function preferred(groups: Group[], first?: string, second?: string) {
  const byCount = groups.slice().sort((a, b) => b.rows.length - a.rows.length)
  const left = groups.find((g) => g.name === first) ?? byCount[0]
  let right = groups.find((g) => g.name === second && g !== left)
  if (left && !right) {
    // Prefer shared evidence, independently of price and timing.
    const profile = (group: Group) => {
      const map = new Map<string, number>()
      for (const row of group.rows) {
        const key = keyFor(row)?.key
        if (key) map.set(key, (map.get(key) ?? 0) + 1)
      }
      return map
    }
    const baseline = profile(left)
    let support = -1
    for (const group of byCount) {
      if (group === left) continue
      let common = 0
      for (const [bucket, count] of profile(group)) common += Math.min(count, baseline.get(bucket) ?? 0)
      if (common > support) {
        support = common
        right = group
      }
    }
  }
  return { left, right }
}

/** When a selected pair has no overlap, look for a single shared tier
 * without constructing or timing all possible group pairs. */
export function otherPair(groups: Group[], anchor: string) {
  const cells = new Map<string, Map<string, number>>()
  for (const group of groups) {
    for (const row of group.rows) {
      const key = keyFor(row)?.key
      if (!key) continue
      const counts = cells.get(key) ?? new Map<string, number>()
      counts.set(group.name, (counts.get(group.name) ?? 0) + 1)
      cells.set(key, counts)
    }
  }
  let choice: { left: string; right: string; kept: boolean; count: number } | undefined
  for (const counts of cells.values()) {
    if (counts.size < 2) continue
    const kept = counts.has(anchor)
    const [a, b] = [...counts].sort(
      ([na, ca], [nb, cb]) => Number(nb === anchor) - Number(na === anchor) || cb - ca,
    )
    const count = Math.min(a[1], b[1])
    if (!choice || (kept && !choice.kept) || (kept === choice.kept && count > choice.count))
      choice = { left: a[0], right: b[0], kept, count }
  }
  return choice
}

export const dayOfSample = (row: Observation) => dateKey(new Date(row.at))
export function align(source: Cohort, datesOnly: boolean, chargedOnly: boolean) {
  const day = dayOfSample
  const eligible = (group: Group) =>
    chargedOnly ? group.rows.filter((row) => row.bill === 'linked') : group.rows
  const left = eligible(source.left),
    right = eligible(source.right)
  const daysA = new Set(left.map(day)),
    daysB = new Set(right.map(day))
  const common = new Set([...daysA].filter((value) => daysB.has(value)))
  const make = (name: string, data: Observation[]): Group => {
    const rows = datesOnly ? data.filter((row) => common.has(day(row))) : data
    return { name, rows, stats: describe(rows) }
  }
  const a = make(source.left.name, left),
    b = make(source.right.name, right)
  const active = a.rows.length && b.rows.length ? { ...source, left: a, right: b } : undefined
  return {
    active,
    source,
    datesOnly,
    chargedOnly,
    daysA: daysA.size,
    daysB: daysB.size,
    shared: common.size,
  }
}
export type Alignment = ReturnType<typeof align>

/** Keep days with only one side visible. A missing side has no measured duration. */
export function daily(cohort: Cohort) {
  const left = groupBy(cohort.left.rows, dayOfSample)
  const right = groupBy(cohort.right.rows, dayOfSample)
  return [...new Set([...left.keys(), ...right.keys()])]
    .sort()
    .reverse()
    .map((day) => ({
      day,
      values: [describe(left.get(day) ?? []), describe(right.get(day) ?? [])],
    }))
}
