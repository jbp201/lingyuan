import { categoryLimit, itemLimit, surveyFields, surveyOptions, type Survey } from './model'

const integer = /^[+-]?[0-9]+(?:\.0+)?$/
const validBound = (field: string) => /^-?[0-9]+$/.test(field.trim()) && Math.abs(Number(field)) <= 9999
export const gradeRange = (v: Survey) =>
  validBound(v.low) &&
  validBound(v.high) &&
  Number(v.high) > Number(v.low) &&
  Number(v.high) - Number(v.low) <= 10
const missingValues = (v: Survey) =>
  new Set(['', ...v.markers.split(/[,，、；;]/).map((item) => item.trim())])

function grade(value: string, low: number, high: number) {
  if (!integer.test(value)) return 'invalid'
  const raw = Number(value)
  return raw < low || raw > high ? 'outside' : raw
}
export function validCounts(fields: string[], rows: string[][], v: Survey) {
  if (!gradeRange(v)) return
  const low = Number(v.low),
    high = Number(v.high),
    markers = missingValues(v)
  return fields.map((_, i) => {
    let count = 0
    for (const row of rows) {
      const value = (row[i] ?? '').trim()
      if (!markers.has(value) && typeof grade(value, low, high) === 'number') count++
    }
    return count
  })
}

export type Issue = { row: number; empty: string[]; outside: string[]; invalid: string[] }
export type Preview = {
  used: number
  excluded: Issue[]
  empty: number
  outside: number
  invalid: number
  issues: string[]
  levels: [string[], string[]]
  sparse: number
  sample: { row: number; total: number; score: number; raw: number[]; scored: number[] }[]
}
export function inspectSurvey(fields: string[], rows: string[][], v: Survey): Preview {
  const preview: Preview = {
    used: 0,
    excluded: [],
    empty: 0,
    outside: 0,
    invalid: 0,
    issues: [],
    levels: [[], []],
    sparse: 0,
    sample: [],
  }
  const { issues } = preview
  const likert = v.kind === 'likert'
  const variables = likert ? v.items : [v.x, v.y]
  const names = surveyFields(v)
  const low = Number(v.low),
    high = Number(v.high)
  const markers = missingValues(v)
  if (!rows.length) issues.push('所选工作表没有数据行。')
  if (likert) {
    if (variables.length < 2 || variables.length > itemLimit)
      issues.push('请选择 2 至 ' + itemLimit + ' 道题。')
    if (!gradeRange(v)) issues.push('上下限须为 −9999 到 9999 之间的整数，包含 2 至 11 个连续分值。')
    else if (Array.from(markers).some((m) => integer.test(m) && Number(m) >= low && Number(m) <= high))
      issues.push('缺失标记与有效分值重叠，请换用量表范围外的编码。')
    if (
      v.reverse.some((field) => !variables.includes(field)) ||
      new Set(v.reverse).size !== v.reverse.length
    )
      issues.push('反向题应当属于选中的题组，且每题只出现一次。')
  } else if (!v.x || !v.y) issues.push('请为行和列各选一个分类字段。')
  if (v.id && variables.includes(v.id)) issues.push('编号与分析字段重复，请清除编号或改选另一列。')
  else if (names.every(Boolean) && new Set(names).size !== names.length)
    issues.push('分析字段和编号列不能重复。')
  if (names.some((name) => name.includes('\0'))) issues.push('表头有无法读取的空字符，请先清理。')
  if (names.some((name) => !!name && !fields.includes(name))) issues.push('找不到已选字段，请重新选择。')
  if (
    names.some((name) => name.length > 240) ||
    new TextEncoder().encode(JSON.stringify(surveyOptions(v))).length > 14000
  )
    issues.push('所选字段名称过长，请使用简短的题号或标题。')
  if (issues.length) return preview

  const indices = variables.map((name) => fields.indexOf(name))
  const reverse = variables.map((name) => v.reverse.includes(name))
  const idIndex = v.id ? fields.indexOf(v.id) : -1
  const seen = new Map<string, number>()
  const counts = [new Map<string, number>(), new Map<string, number>()]
  let longLabel = false,
    idError = ''
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      number = i + 2
    const entry: Issue = { row: number, empty: [], outside: [], invalid: [] }
    let total = 0
    const record =
      likert && !preview.sample.length
        ? { row: number, total: 0, score: 0, raw: [] as number[], scored: [] as number[] }
        : undefined
    const pair: string[] = []
    for (let j = 0; j < indices.length; j++) {
      const value = (row[indices[j]] ?? '').trim()
      if (value.includes('\0')) {
        issues.push('表格第 ' + number + ' 行含无法读取的空字符，请先清理。')
        return preview
      }
      const key = likert ? 'Q' + (j + 1) : j ? '列变量' : '行变量'
      if (markers.has(value)) entry.empty.push(key)
      else if (!likert) pair.push(value)
      else {
        const raw = grade(value, low, high)
        if (typeof raw !== 'number') entry[raw].push(key)
        else {
          const score = reverse[j] ? low + high - raw : raw
          total += score
          if (record) {
            record.raw.push(raw)
            record.scored.push(score)
          }
        }
      }
    }
    if (entry.empty.length || entry.outside.length || entry.invalid.length) {
      if (entry.empty.length) preview.empty++
      if (entry.outside.length) preview.outside++
      if (entry.invalid.length) preview.invalid++
      preview.excluded.push(entry)
      continue
    }
    preview.used++
    if (idIndex >= 0) {
      const id = (row[idIndex] ?? '').trim()
      if (id.includes('\0')) idError ||= '表格第 ' + number + ' 行的编号含无法读取的空字符。'
      else if (!id) idError ||= '表格第 ' + number + ' 行的编号缺失，请核对。'
      else if (seen.has(id))
        idError ||= '表格第 ' + seen.get(id) + ' 行和第 ' + number + ' 行编号相同，请确认一人一行。'
      else seen.set(id, number)
    }
    if (record) preview.sample.push({ ...record, total, score: total / indices.length })
    if (!likert) {
      for (let side = 0; side < 2; side++) {
        const key = pair[side]
        counts[side].set(key, (counts[side].get(key) ?? 0) + 1)
        if (key.length > 120 || Array.from(key).length > 60) longLabel = true
      }
    }
  }
  if (idError) issues.push(idError)
  if (!likert) {
    preview.levels = [Array.from(counts[0].keys()), Array.from(counts[1].keys())]
    if (counts.some((side) => side.size > categoryLimit))
      issues.push('每个变量最多 ' + categoryLimit + ' 类。请确认没有误选编号或连续数值列。')
    else if (longLabel) issues.push('类别名称最多 60 个字符，请检查是否误选开放题。')
    else
      for (const r of counts[0].values())
        for (const c of counts[1].values()) if (r * c < 5 * preview.used) preview.sparse++
  }
  return preview
}

export function describeIssue(issue: Issue) {
  return [
    issue.empty.length ? '缺失 ' + issue.empty.join('、') : '',
    issue.outside.length ? '越界 ' + issue.outside.join('、') : '',
    issue.invalid.length ? '格式或非整数 ' + issue.invalid.join('、') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
