import { columnName, maxCols } from '../delimited'
import { area, short, sourceProblem, type Input, type Mapping, type Source } from './model'
import { cellAt, identifier, plain, validText } from './values'

interface BaseColumn {
  x: number
  label: string
  sample: string
  repeated: boolean
}
export interface Column extends BaseColumn {
  rule?: Mapping
  name: string
  problem?: string
  target: number
}
export interface Layout {
  input: Input
  columns: Column[]
  targets: Column[]
  missing: string[]
  extra: string[]
  issues: number
}
export interface Field {
  name: string
  autoText: boolean
  text: boolean
  count: number
}
export interface Plan {
  sheets: Layout[]
  fields: Field[]
  trace: string[]
  error: string
}
export const fieldProblem = (s: string) =>
  !s
    ? '缺少列名'
    : s.length > 160
      ? '列名超过 160 字符'
      : /^[\s\p{Cf}]*[=+@-]/u.test(s)
        ? '请改用普通文字列名'
        : /[\r\n]/.test(s) || !validText(s)
          ? '列名含换行或不支持的字符'
          : ''
const cache = new WeakMap<Source, { area: string; columns: BaseColumn[] }>()

// Keep the active source's two samples while the author edits its aliases.
// All cache values are released with the temporary source, not kept by ID.
function baseColumns(input: Input) {
  const { src } = input
  const r = area(input)!
  const key = JSON.stringify(r),
    known = cache.get(src)
  if (known?.area === key) return known.columns
  const columns: BaseColumn[] = [],
    counts = new Map<string, number>()
  for (let x = r.left; x <= r.right; x++) {
    if (src.hints?.hiddenColumns.has(x)) continue
    const label = plain(src, src.sheet.rows[r.top]?.[x] ?? '').trim()
    const samples: string[] = []
    for (let y = r.top + 1; y <= r.bottom && samples.length < 2; y++) {
      if (!src.sheet.rows[y]?.[x]) continue
      const value = cellAt(src, y, x, true).text
      if (value !== '') samples.push(short(value, 28))
    }
    if (!label && !samples.length) continue
    columns.push({ x, label, sample: samples.join(' · '), repeated: false })
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  for (const column of columns) column.repeated = (counts.get(column.label) ?? 0) > 1
  cache.set(src, { area: key, columns })
  return columns
}

export function inspectInputs(inputs: Input[]) {
  if (inputs.length < 2) return '请至少选择两张明细表。'
  for (const item of inputs) {
    const error = sourceProblem(inputs, item)
    if (error) return item.src.sheet.name + ' · ' + error
    if (!validText(item.alias) || !validText(item.src.sheet.name))
      return '请检查来源标记和表名中的特殊字符。'
  }
  return ''
}

export function plan(inputs: Input[], trace: boolean, marked: ReadonlySet<string>): Plan {
  const issue = inspectInputs(inputs)
  if (issue) return { sheets: [], fields: [], trace: [], error: issue }
  const positions = new Map<string, number>()
  const fields: Field[] = []
  const sheets: Layout[] = []
  for (const input of inputs) {
    const columns: Column[] = baseColumns(input).map((base) => {
      const rule = input.rules[base.x]
      const name = rule?.mode === 'ignore' ? '' : (rule?.name ?? base.label).trim()
      const problem =
        rule?.mode === 'ignore' ? '' : !rule && base.repeated ? '原表重名，请逐列指定' : fieldProblem(name)
      return { ...base, name, rule, problem, target: -1 }
    })
    const counts = new Map<string, number>()
    for (const col of columns)
      if (!col.problem && col.name) counts.set(col.name, (counts.get(col.name) ?? 0) + 1)
    const extra: string[] = []
    for (const col of columns) {
      if (col.problem || !col.name) continue
      if ((counts.get(col.name) ?? 0) > 1) {
        col.problem = '同一张表的两列不能写入同一字段'
        continue
      }
      let target = positions.get(col.name)
      if (target === undefined) {
        target = fields.length
        positions.set(col.name, target)
        fields.push({ name: col.name, autoText: false, text: marked.has(col.name), count: 0 })
        if (sheets.length) extra.push(col.name)
      }
      col.target = target
      const field = fields[target]
      field.count++
      if (identifier(col.name) || identifier(col.label)) {
        field.autoText = true
        field.text = true
      }
    }
    const targets = columns.filter((c) => c.target >= 0).sort((a, b) => a.target - b.target)
    sheets.push({
      input,
      columns,
      targets,
      extra,
      missing: [],
      issues: columns.filter((c) => !!c.problem).length,
    })
  }
  for (const sheet of sheets) {
    const offered = new Set(sheet.targets.map((c) => c.name))
    sheet.missing = fields.filter((v) => !offered.has(v.name)).map((v) => v.name)
  }
  const notes = trace
    ? ['来源标记', '来源工作表', '原行号'].map((label) => {
        let name = label
        for (let n = 2; positions.has(name); n++) name = label + '（' + n + '）'
        return name
      })
    : []
  let error = ''
  for (const { input, columns, targets } of sheets) {
    const first = columns.find((c) => c.problem)
    const where = short(input.alias, 35) + ' · ' + input.src.sheet.name
    if (first) {
      error = where + ' · ' + columnName(first.x) + ' 列' + first.problem
      break
    }
    if (!targets.length) {
      error = where + ' 没有保留字段。请保留至少一列或移除该表。'
      break
    }
  }
  if (!error && fields.length + notes.length > maxCols)
    error =
      '加上来源信息共 ' +
      (fields.length + notes.length) +
      ' 列，超过 200 列。请合并同义列或忽略不需要的列。'
  return { fields, sheets, trace: notes, error }
}

export function setRule(item: Input, x: number, rule?: Mapping) {
  const rules = { ...item.rules }
  if (rule) rules[x] = rule
  else delete rules[x]
  return { ...item, rules }
}

/** A one-cell opening line is only a hint. Leave it untouched until the
 * user explicitly picks the actual header, individually or as a group. */
export function firstCandidate(s: Source) {
  if (s.sheet.rows[s.first].filter((v) => v.trim()).length !== 1) return 0
  let candidate = s.first + 1
  while (candidate < s.last && !s.sheet.rows[candidate].some((v) => v.trim())) candidate++
  return candidate < s.last && s.sheet.rows[candidate].filter((v) => v.trim()).length >= 2
    ? candidate + 1
    : 0
}
function signature(input: Input, header: number) {
  if (
    !header ||
    input.left !== 0 ||
    input.right !== input.src.width - 1 ||
    !area(input) ||
    header >= Number(input.last)
  )
    return
  const src = input.src
  const fields = Array.from({ length: src.width }, (_, x) => x)
    .filter((x) => !src.hints?.hiddenColumns.has(x))
    .map((x) => plain(src, src.sheet.rows[header - 1]?.[x] ?? '').trim())
  if (fields.length < 2 || fields.some(fieldProblem) || new Set(fields).size !== fields.length) return
  return JSON.stringify(fields.sort())
}
export function compatibleHeaders(inputs: Input[], chosen: Input) {
  const matched = new Map<Input, number>()
  const header = firstCandidate(chosen.src)
  if (Number(chosen.header) !== header) return matched
  const expected = signature(chosen, header)
  if (!expected) return matched
  for (const row of inputs) {
    if (row === chosen || Object.keys(row.rules).length || Number(row.header) !== row.src.first + 1)
      continue
    const candidate = firstCandidate(row.src)
    if (signature(row, candidate) === expected) matched.set(row, candidate)
  }
  return matched
}
export function alignPeers(sheets: Layout[], chosen: Layout, col: Column) {
  const changed = new Map<Input, Input>()
  if (!col.rule || col.repeated || !col.label || col.problem) return changed
  for (const tab of sheets) {
    if (tab === chosen) continue
    const other = tab.columns.find((v) => v.label === col.label && !v.repeated && !v.rule)
    if (!other || (col.name && tab.columns.some((v) => v !== other && v.name === col.name))) continue
    changed.set(tab.input, setRule(tab.input, other.x, col.rule))
  }
  return changed
}
