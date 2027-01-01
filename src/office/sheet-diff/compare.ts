import { rawAtom } from '../../studio/sheets/formula'
import { cellFormat, generatedAtom } from '../../studio/sheets/generated/types'
import { address } from '../../studio/sheets/delimited'
import { isPercentFormat, percentLiteral } from '../../studio/sheets/percent'
import { plain, rawAt, type Table, type Mapping, type Side } from './table'

export type Category = 'changed' | 'added' | 'removed' | 'review' | 'same'
export const aspects = { content: '内容变化', formula: '公式变化', type: '类型变化' }
export type Aspect = keyof typeof aspects
export type Choice = Category | Aspect | 'all'
export const isAspect = (s: Choice): s is Aspect => Object.hasOwn(aspects, s)
export const labels: Record<Category, string> = {
  changed: '字段变化',
  added: '新增编号',
  removed: '缺少编号',
  review: '待核对',
  same: '已比字段相同',
}
export type Group = {
  keys: string[]
  left: number[]
  right: number[]
  issue?: string
  status: Category
  differences: number[]
  classified?: Record<Aspect, number[]>
  selected?: Aspect
  zeros?: boolean
}
type RecordSet = {
  rows: Group[]
  count: Record<Category, number>
  skipped: Record<Side, number>
  cells: number
  changed: Record<Aspect, number>
  formulas: number
}
export type Report = RecordSet & { map: Mapping }

export function keyValues(map: Mapping, which: Side, y: number) {
  return map.keys.map((pair) => plain(rawAt(map[which], y, pair[which].column)))
}
export function cell(t: Table, y: number, x: number): { text: string; type: string; display?: string } {
  const value = rawAt(t, y, x)
  const text = plain(value)
  if (value.startsWith('=')) return { text, type: '公式原文' }
  if (!text) return { text, type: '空白' }
  if (value.startsWith("'")) return { text, type: '文本' }
  const v = t.sheet.generated ? generatedAtom(t.sheet, y, x, value, rawAtom) : rawAtom(value)
  const style = t.sheet.generated?.columns[x]?.kind
  if (typeof v === 'number') {
    const pct = t.sheet.generated
      ? isPercentFormat(cellFormat(t.sheet, y, x, v))
      : isPercentFormat(t.sheet.percentFormats?.[address(y, x)]) || value.trim().endsWith('%')
    const type = style === 'date' || style === 'datetime' ? '日期' : pct ? '百分比' : '数值'
    return { text, type, display: pct && !/[%％]$/u.test(text.trim()) ? percentLiteral(v) : undefined }
  }
  return { text, type: typeof v === 'boolean' ? '布尔值' : '文本' }
}

const blankGroup = (keys: string[]): Group => ({
  left: [],
  right: [],
  keys,
  status: 'review',
  differences: [],
})
const compact = (keys: string[]) =>
  JSON.stringify(keys.map((k) => (/^\d+$/u.test(k) ? k.replace(/^0+(?=\d)/u, '') : k)))

/** Keep uncertain keys separate. A repeated or padded key on either side
 * quarantines its counterpart too, even when the other side is unique. */
export function compareSheets(map: Mapping): Report {
  const blocks = new Map<string, Group>()
  const rows: Group[] = []
  const count = { changed: 0, added: 0, removed: 0, review: 0, same: 0 }
  const changed = { content: 0, formula: 0, type: 0 }
  const skipped = { left: 0, right: 0 }
  let formulas = 0,
    cells = 0
  function add(which: Side) {
    const t = map[which]
    for (let y = t.header + 1; y <= t.last; y++) {
      const row = t.sheet.rows[y]
      if (!row.some((s) => plain(s).trim())) {
        skipped[which]++
        continue
      }
      const raw = map.keys.map((p) => rawAt(t, y, p[which].column))
      const values = raw.map(plain)
      const key = values.map((s) => s.replace(/\p{Cf}/gu, '').trim())
      if (raw.some((v) => v.startsWith('=')) || key.some((v) => !v)) {
        const issue = blankGroup(values)
        issue.issue = raw.some((v) => v.startsWith('=')) ? '编号含公式，未计算' : '编号缺失'
        issue[which].push(y)
        rows.push(issue)
        continue
      }
      const id = JSON.stringify(key)
      let group = blocks.get(id)
      if (!group) {
        group = blankGroup(key)
        blocks.set(id, group)
        rows.push(group)
      }
      group[which].push(y)
      if (key.some((k, i) => values[i] !== k)) group.issue = '编号有首尾空白或不可见字符'
    }
  }
  add('right')
  add('left')
  const oldNumbers = new Set<string>(),
    newNumbers = new Set<string>()
  for (const group of rows) {
    const { left, right } = group
    if (left.length > 1 || right.length > 1)
      group.issue = group.issue ? '编号重复且存在空白或不可见字符' : '编号重复'
    if (group.issue) {
      count.review++
      continue
    }

    if (!left.length) {
      group.status = 'added'
      newNumbers.add(compact(group.keys))
    } else if (!right.length) {
      group.status = 'removed'
      oldNumbers.add(compact(group.keys))
    } else {
      for (const [i, p] of map.values.entries()) {
        const a = cell(map.left, left[0], p.left.column)
        const b = cell(map.right, right[0], p.right.column)
        const formula = a.type === '公式原文' || b.type === '公式原文'
        if (formula) formulas++
        if (a.text === b.text && a.type === b.type) continue
        group.differences.push(i)
        const classified: Record<Aspect, number[]> = (group.classified ??= {
          content: [],
          formula: [],
          type: [],
        })
        if (formula) {
          classified.formula.push(i)
          changed.formula++
        } else if (a.text !== b.text) {
          classified.content.push(i)
          changed.content++
        }
        if (a.type !== b.type) {
          classified.type.push(i)
          changed.type++
        }
      }
      cells += group.differences.length
      group.status = group.differences.length ? 'changed' : 'same'
    }
    count[group.status]++
  }
  for (const group of rows) {
    if (group.status === 'added') group.zeros = oldNumbers.has(compact(group.keys))
    if (group.status === 'removed') group.zeros = newNumbers.has(compact(group.keys))
  }
  return { map, rows, count, skipped, formulas, cells, changed }
}

export function describe(report: Report, type: Category) {
  return type === 'same' && !report.map.values.length ? '同号未比较字段' : labels[type]
}

export function find(report: Report, type: Choice, query: string) {
  const input = query.trim().toLowerCase()
  const out: Group[] = []
  for (const row of report.rows) {
    if (input && !row.keys.some((k) => k.toLowerCase().includes(input))) continue
    if (isAspect(type)) {
      const differences = row.classified?.[type]
      if (differences?.length) out.push({ ...row, differences, selected: type })
    } else if (type === 'all' ? row.status !== 'same' : type === row.status) out.push(row)
  }
  return out
}
export const namedKey = (keys: string[]) => keys.map((v) => v || '〔空白〕').join(' / ')
export function lineCount(rows: Group[]) {
  return rows.reduce(
    (n, r) =>
      n + (r.status === 'changed' ? r.differences.length : r.issue ? r.left.length + r.right.length : 1),
    0,
  )
}
