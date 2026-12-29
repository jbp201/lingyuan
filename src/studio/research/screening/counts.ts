import { accepted, groupsOf, isPrimary, roster, type Project, type RecordItem, type Round } from './model'
import { clusters } from './duplicates'

export function reasons(p: Project, round: Round, items: RecordItem[]) {
  const grouped = new Map<string, number>()
  for (const r of items) {
    const label = accepted(p, r.code, round).effective?.reason
    if (label) grouped.set(label, (grouped.get(label) ?? 0) + 1)
  }
  return [...grouped].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

export function statuses(p: Project, round: Round) {
  const items = roster(p, round)
  const bucket = (): RecordItem[] => []
  const state = {
    items,
    pending: bucket(),
    hold: bucket(),
    conflicts: bucket(),
    same: bucket(),
    different: bucket(),
    discussed: bucket(),
    exclude: bucket(),
    pass: bucket(),
    missing: bucket(),
  }
  for (const row of items) {
    const current = accepted(p, row.code, round)
    if (current.other && !current.differs) state.same.push(row)
    if (current.differs) state.different.push(row)
    if (current.final) state.discussed.push(row)
    if (!current.own) state.pending.push(row)
    else if (current.conflict) state.conflicts.push(row)
    else if (current.effective) {
      const choice = current.effective.choice
      state[choice === 'include' ? 'pass' : choice].push(row)
    }
  }
  return state
}
export function totals(p: Project) {
  if (!isPrimary(p)) throw new Error('复核任务仅汇总分配的一轮。')
  const a = statuses(p, 'title'),
    b = statuses(p, 'full')
  const duplicate = p.pool.records.filter((r) => p.work.rows[r.code]?.duplicate)
  const groups = new Map<string, string[]>()
  let unmapped = 0
  for (const row of b.pass) {
    const ids = groupsOf(p.work.rows[row.code]?.study)
    if (!ids.length) unmapped++
    for (const id of ids) {
      const rows = groups.get(id) ?? []
      rows.push(row.code)
      groups.set(id, rows)
    }
  }
  const retrieved = b.hold.length + b.exclude.length + b.pass.length
  const pending =
    a.pending.length +
    a.hold.length +
    a.conflicts.length +
    b.pending.length +
    b.hold.length +
    b.conflicts.length
  const suspects = clusters(p).filter((c) => !c.kept).length
  const first = reasons(p, 'title', a.exclude),
    last = reasons(p, 'full', b.exclude),
    lost = reasons(p, 'full', b.missing)
  const sum = (rows: [string, number][]) => rows.reduce((total, row) => total + row[1], 0)
  const checks = [
    {
      name: '题录总数',
      actual: p.pool.records.length,
      total: duplicate.length + a.items.length,
      parts: '标记重复 + 保留记录',
    },
    {
      name: '题摘范围',
      actual: a.items.length,
      total: a.pending.length + a.hold.length + a.conflicts.length + a.exclude.length + a.pass.length,
      parts: '待筛 + 待核实 + 分歧 + 排除 + 进入全文',
    },
    {
      name: '全文范围',
      actual: a.pass.length,
      total: b.pending.length + b.conflicts.length + b.missing.length + retrieved,
      parts: '待查 + 分歧 + 未获取 + 已获取并记录',
    },
    {
      name: '已获取并记录',
      actual: retrieved,
      total: b.hold.length + b.exclude.length + b.pass.length,
      parts: '待核实 + 全文排除 + 纳入报告',
    },
    { name: '初筛排除', actual: a.exclude.length, total: sum(first), parts: '初筛主要排除理由合计' },
    { name: '全文排除', actual: b.exclude.length, total: sum(last), parts: '全文主要排除理由合计' },
    { name: '未获取', actual: b.missing.length, total: sum(lost), parts: '未获取理由合计' },
  ]
  const balanced = checks.every((r) => r.actual === r.total)
  const complete = balanced && !pending && !suspects
  const studies = unmapped ? undefined : groups.size
  return {
    a,
    b,
    first,
    last,
    lost,
    duplicate,
    groups,
    unmapped,
    studies,
    retrieved,
    pending,
    suspects,
    checks,
    balanced,
    complete,
  }
}
export type Totals = ReturnType<typeof totals>
export function phase(p: Project, row: RecordItem) {
  const code = row.code
  const repeated = p.work.rows[code]?.duplicate
  if (repeated) return '重复 → ' + repeated.keep
  const a = accepted(p, code, 'title'),
    b = accepted(p, code, 'full')
  if (a.conflict) return '初筛分歧'
  if (!a.effective) return '待初筛'
  if (a.effective.choice === 'exclude') return '初筛排除'
  if (a.effective.choice === 'hold') return '初筛待核实'
  if (b.conflict) return '全文分歧'
  if (!b.effective) return '待查全文'
  return (
    {
      include: '纳入报告',
      hold: '全文待核实',
      missing: '未获取',
      exclude: '全文排除',
      pass: '待查全文',
    } as const
  )[b.effective.choice]
}
