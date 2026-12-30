import { checkPlan, columns, type Field, type MatchInput, type Plan, type Side } from './match-model'
import { canonical, decimal, difference, numericValue, reader, type Reading } from './match-values'
import { emptyRecord } from './empty-record'

export const statusNames = {
  same: '一致',
  fill: '可补充',
  different: '字段差异',
  left: '仅主表',
  right: '仅对照表',
  duplicate: '重复关联',
  blank: '空键',
  invalid: '异常',
}
export type Status = keyof typeof statusNames
export const decisions = {
  fill: '补全空白',
  replace: '更新副本',
  append: '写入新列',
  different: '保留原值',
  missing: '对照为空',
  formula: '保护公式',
  within: '容差内',
  equivalent: '口径一致',
  invalid: '异常待查',
  held: '整行暂缓',
}
export type Decision = keyof typeof decisions
export type Item = { row: number; keys: string[] }
export type Change = {
  field: number
  left: string
  right: string
  decision: Decision
  note?: string
  delta?: string
  write?: { value: string; percent?: string }
}
export type MatchRow = {
  left?: Item
  right?: Item
  status: Status
  changes: Change[]
  normalized?: string[]
  note?: string
  group?: number
  adjusted?: boolean
}
export type Stats = {
  counts: Record<Status, number>
  pairs: number
  duplicateGroups: number
  scanned: Record<Side, number>
  skipped: Record<Side, number>
  bySide: Record<Side, { duplicate: number; blank: number; invalid: number }>
  adjusted: number
  tolerated: number
  protected: number
  writeRows: number
  writes: number
  replaced: number
}
export type Report = { rows: MatchRow[]; stats: Stats }
type Indexed = Item & { id?: string; normalized?: string[]; problem?: 'blank' | 'invalid'; note?: string }
type Read = ReturnType<typeof reader>
const empty = (): Reading => ({ text: '', formula: false, error: '', value: '' })

function indexRows(input: MatchInput, side: Side, read: Read) {
  const { book, index, range: r } = input[side]
  const { plan } = input
  const rows: Indexed[] = []
  const groups = new Map<string, Indexed[]>()
  for (let row = r.top + 1; row <= r.bottom; row++) {
    const line = book.sheets[index].rows[row]
    const cellsInRange = line?.slice(r.left, r.right + 1)
    if (
      !cellsInRange?.some((value) => value.trim()) ||
      emptyRecord(cellsInRange, (x) => read(row, r.left + x))
    )
      continue
    const cells = plan.keys.map((key) => read(row, key[side]))
    const keys = cells.map((c) => c.text)
    const item: Indexed = { row, keys }
    rows.push(item)
    if (keys.some((key) => key.length > 2048)) {
      item.problem = 'invalid'
      item.note = '单项匹配键超过 2,048 个字符'
      continue
    }
    const normalized: string[] = []
    for (const [n, cell] of cells.entries()) {
      const value = canonical(cell.text, plan.keys[n].mode, plan)
      if (cell.error || value === undefined) {
        item.problem = 'invalid'
        item.note = '匹配键 ' + (n + 1) + ' · ' + (cell.error || '无法识别日期')
        break
      }
      if (!value) {
        item.problem = 'blank'
        item.note = '匹配键 ' + (n + 1) + ' 为空'
        break
      }
      normalized.push(value)
    }
    if (item.problem) continue
    // JSON arrays preserve field boundaries even when ids contain delimiters.
    const id = JSON.stringify(normalized)
    item.id = id
    item.normalized = normalized
    const bucket = groups.get(id)
    if (bucket) bucket.push(item)
    else groups.set(id, [item])
  }
  return { rows, groups, skipped: r.bottom - r.top - rows.length }
}

function compareField(
  plan: Plan,
  field: Field,
  n: number,
  left: Reading,
  right: Reading,
  present: boolean,
): Change | undefined {
  const base = { field: n, left: left.text, right: right.text }
  const invalid = (note: string): Change => ({ ...base, decision: 'invalid', note })
  if (left.error || right.error)
    return invalid((left.error ? '主表 · ' : '对照表 · ') + (left.error || right.error))
  const blankLeft = !left.text.trim(),
    blankRight = !right.text.trim()
  let delta: string | undefined
  let equal = false
  if (field.mode === 'number') {
    if ((!blankLeft && !decimal(left.text)) || (!blankRight && !decimal(right.text)))
      return invalid('数值格式无法识别')
    if (!blankLeft && !blankRight) {
      const diff = difference(left.text, right.text, field.tolerance)
      if (!diff) return invalid('请检查数值和容差')
      delta = diff.amount
      if (diff.within && !diff.equal)
        return { ...base, decision: 'within', delta, note: '允许相差 ' + field.tolerance }
      equal = diff.equal
    } else equal = blankLeft && blankRight
  } else {
    const a = canonical(left.text, field.mode, plan),
      b = canonical(right.text, field.mode, plan)
    if (a === undefined || b === undefined) return invalid('日期格式无法识别')
    equal = a === b
  }
  if (equal) return left.text === right.text ? undefined : { ...base, decision: 'equivalent' }
  if (blankRight) return { ...base, decision: 'missing', note: '空值不清除主表内容' }
  if (field.action === 'check') return { ...base, decision: 'different', delta, note: '仅核对' }
  if (left.formula) return { ...base, decision: 'formula', delta, note: '公式所在单元格不回填' }
  if (present && field.action === 'empty')
    return { ...base, decision: 'different', delta, note: '已有内容，仅补空白' }
  return {
    ...base,
    decision: field.action === 'append' ? 'append' : present ? 'replace' : 'fill',
    delta,
    write: {
      value: field.mode === 'number' ? numericValue(right) : right.value,
      percent: right.percent ?? (field.mode === 'number' ? left.percent : undefined),
    },
  }
}

function paired(input: MatchInput, a: Indexed, b: Indexed, readA: Read, readB: Read): MatchRow {
  const { left, plan } = input
  const changes: Change[] = []
  for (const [n, field] of plan.fields.entries()) {
    const adding = field.action === 'append'
    const prior = adding ? empty() : readA(a.row, field.left)
    const present = !adding && !!left.book.sheets[left.index].rows[a.row]?.[field.left]
    const result = compareField(plan, field, n, prior, readB(b.row, field.right), present)
    if (result) changes.push(result)
  }
  let status: Status = 'same'
  if (changes.some((c) => c.decision === 'invalid')) {
    status = 'invalid'
    // If a field can't be verified, avoid partially filling its row.
    for (const change of changes)
      if (change.write) {
        delete change.write
        change.decision = 'held'
      }
  } else if (changes.some((c) => !['equivalent', 'within', 'fill', 'append'].includes(c.decision)))
    status = 'different'
  else if (changes.some((c) => c.write)) status = 'fill'
  const adjusted = a.keys.some((key, i) => key !== b.keys[i])
  return {
    left: { row: a.row, keys: a.keys },
    right: { row: b.row, keys: b.keys },
    normalized: a.normalized,
    adjusted,
    status,
    changes,
  }
}

export function compareTables(input: MatchInput): Report {
  checkPlan(input, columns(input))
  const a = reader(input.left.book, input.left.index, input.left.widths),
    b = reader(input.right.book, input.right.index, input.right.widths)
  const left = indexRows(input, 'left', a),
    right = indexRows(input, 'right', b)
  if (!left.rows.length && !right.rows.length)
    throw new Error('两个区域都没有明细，请检查表头行和数据范围。')
  const stats: Stats = {
    counts: { same: 0, fill: 0, different: 0, left: 0, right: 0, duplicate: 0, blank: 0, invalid: 0 },
    scanned: { left: left.rows.length, right: right.rows.length },
    skipped: { left: left.skipped, right: right.skipped },
    bySide: { left: { duplicate: 0, blank: 0, invalid: 0 }, right: { duplicate: 0, blank: 0, invalid: 0 } },
    pairs: 0,
    duplicateGroups: 0,
    adjusted: 0,
    tolerated: 0,
    protected: 0,
    writeRows: 0,
    writes: 0,
    replaced: 0,
  }
  const rows: MatchRow[] = []
  const duplicates = new Map<string, number>()
  function add(row: MatchRow) {
    rows.push(row)
    stats.counts[row.status]++
    if (row.left && row.right) stats.pairs++
    else if (row.status === 'duplicate' || row.status === 'blank' || row.status === 'invalid')
      stats.bySide[row.left ? 'left' : 'right'][row.status]++
    if (row.adjusted) stats.adjusted++
    if (row.changes.some((item) => item.write)) stats.writeRows++
    for (const item of row.changes) {
      if (item.write) stats.writes++
      if (item.decision === 'replace') stats.replaced++
      if (item.decision === 'formula') stats.protected++
      if (item.decision === 'within') stats.tolerated++
    }
  }
  // Preserve source order. For an ambiguous key, emit every physical row
  // from both sides exactly once. Do not choose a winner or form a product.
  function assess(side: Side, item: Indexed) {
    const own = { row: item.row, keys: item.keys }
    const base = { [side]: own, changes: [] as Change[], normalized: item.normalized }
    if (!item.id) {
      add({ ...base, status: item.problem ?? 'invalid', note: item.note })
      return
    }
    const one = left.groups.get(item.id) ?? [],
      two = right.groups.get(item.id) ?? []
    if (one.length > 1 || two.length > 1) {
      let group = duplicates.get(item.id)
      if (!group) {
        group = ++stats.duplicateGroups
        duplicates.set(item.id, group)
      }
      add({
        ...base,
        status: 'duplicate',
        group,
        note: '第 ' + group + ' 组 · 主表 ' + one.length + ' 行，对照表 ' + two.length + ' 行',
      })
    } else if (!one.length || !two.length) add({ ...base, status: side })
    else if (side === 'left') add(paired(input, item, two[0], a, b))
  }
  for (const item of left.rows) assess('left', item)
  for (const item of right.rows) assess('right', item)
  for (const side of ['left', 'right'] as const) {
    const counts = stats.bySide[side]
    if (
      stats.scanned[side] !==
      stats.pairs + stats.counts[side] + counts.duplicate + counts.blank + counts.invalid
    )
      throw new Error('原始行数与核对结果不符，请检查所选范围。')
  }
  return { stats, rows }
}

export function selectedWrites(report: Report, skipped: ReadonlySet<number>) {
  let cells = report.stats.writes,
    replaced = report.stats.replaced,
    rows = report.stats.writeRows
  if (skipped.size)
    for (const item of report.rows) {
      if (!item.left || !skipped.has(item.left.row) || !item.changes.some((c) => c.write)) continue
      rows--
      for (const change of item.changes)
        if (change.write) {
          cells--
          if (change.decision === 'replace') replaced--
        }
    }
  return { cells, replaced, rows }
}
