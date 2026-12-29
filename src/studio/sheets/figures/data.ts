import { clean, normalizeUnit } from './source'
import { percentLiteral } from '../percent'
import { uncertainty } from './uncertainty'
import type { AxisRules, Data, DataSource, Field, Findings, Reading, Rules, UnitInfo } from './model'

function scalar(cell: Reading, mode: AxisRules['interpretation']): number | null {
  const value = cell.numeric
  if (value === undefined) return null
  if (mode === 'raw' || (mode === 'points' && !cell.percent)) return value
  if (cell.percent || mode === 'fraction') return Number(percentLiteral(value).slice(0, -1))
  return value
}

function unitFor(
  fields: Field[],
  cells: Reading[],
  rules: AxisRules,
  side: string,
  issues: string[],
  notes: string[],
): UnitInfo {
  const units = new Set<string>()
  for (const f of fields) if (f.unit && f.unit !== '%') units.add(f.unit)
  let ratio = 0,
    plain = 0
  for (const cell of cells)
    if (cell.numeric !== undefined) {
      if (cell.percent) ratio++
      else plain++
      if (cell.unit) units.add(cell.unit)
    }
  const requested = rules.unitMode === 'custom' ? normalizeUnit(clean(rules.unit)) : ''
  const headerPercent = fields.some((f) => f.unit === '%') || requested === '%'
  const mode = rules.interpretation
  const percent = mode === 'fraction' || mode === 'points' || (mode === 'auto' && ratio > 0)
  if (units.size > 1)
    issues.push(
      side + '的单位不同（' + [...units].join('、') + '），请分开制图，或先在工作表换算到相同单位。',
    )
  if (mode === 'auto' && ratio && plain)
    issues.push(side + '混有百分比和普通数字。请说明普通数字是比例值还是百分数。')
  else if (mode === 'auto' && plain && headerPercent)
    issues.push(side + '标有 %，但存在未设百分比格式的数值。请选择百分比口径。')
  if ((percent || ratio) && units.size)
    issues.push(side + '把百分比和 ' + [...units][0] + ' 放在了一起，请分别制图。')
  if (mode === 'raw' && requested === '%')
    issues.push(side + '按存储值绘制时不能直接加 %。请改用百分比口径。')
  const original = [...units][0] || ''
  if (requested && requested !== '%' && percent) issues.push(side + '使用百分比刻度，不能同时加其他单位。')
  else if (original && requested && original !== requested)
    issues.push(side + '原始单位是 ' + original + '。修改标签不会换算数据，请先在原表的副本换算。')
  if (mode === 'raw' && ratio) notes.push(side + '按底层数值绘图，百分比以原比例值显示（如 50% 为 0.5）。')
  if (mode === 'fraction' && plain) notes.push(side + '的普通数按比例值转为百分比（如 0.5 为 50%）。')
  if (mode === 'points' && plain) notes.push(side + '的普通数直接视为百分数（如 50 为 50%）。')
  if (
    mode === 'auto' &&
    plain &&
    !ratio &&
    fields.some((f) => /(?:占比|比率|百分率|百分数|百分比|达成率|完成率|通过率|合格率)/.test(f.name))
  )
    notes.push(side + '未设百分比格式，按普通数值绘制。如需百分比请指定口径。')
  if (fields.length > 1 && original && fields.some((f) => !f.unit) && !cells.some((c) => c.unit))
    notes.push('部分列未注明单位，请确认所选系列的量纲一致。')
  const label = fields.length === 1 ? fields[0].label : '数值'
  return {
    title: clean(rules.title) || label,
    percent,
    unit: percent || rules.unitMode === 'omit' ? '' : requested || original,
  }
}
export function axisTitle(info: UnitInfo) {
  return info.unit ? info.title + '（' + info.unit + '）' : info.title
}
export const exact = (n: number, percent: boolean) => String(n) + (percent ? '%' : '')
export const seriesLabel = (field: Field, rules: Rules) =>
  clean(rules.names[field.col] ?? '') || field.label
export function prepare(source: DataSource, rules: Rules): Findings {
  const { records, metrics } = source
  const issues: string[] = [],
    notices: string[] = []
  const result: Findings = {
    audit: [],
    issues,
    notices,
    skippedTotals: 0,
    omitted: 0,
    blanks: 0,
    errors: 0,
    converted: 0,
    points: 0,
    fallback: 0,
  }
  const scatter = rules.kind === 'scatter'
  const series = metrics.map((field) => ({
    col: field.col,
    name: seriesLabel(field, rules),
    uncertainty: source.fields.fields.find((f) => f.col === source.fields.spread[field.col]),
  }))
  const names = new Set<string>()
  let renamed = false
  for (const [i, s] of series.entries()) {
    if (names.has(s.name)) {
      s.name += ' · ' + metrics[i].letter
      renamed = true
    }
    if (names.has(s.name)) issues.push('系列名重复，请在数据栏中改名。')
    if (s.name.length > 132) issues.push('系列名较长，请在数据栏中缩短后再制图。')
    names.add(s.name)
  }
  if (renamed) notices.push('同名系列已在图例中加上列字母，可在数据栏改名。')
  const validKey = (key: Reading) => !scatter || key.numeric !== undefined
  const selected: Reading[] = [],
    keys: Reading[] = []
  const rows: Data['rows'] = []
  const used = new Set<string>()
  const counts = series.map(() => 0)
  let duplicate = 0,
    invalidX = 0,
    unsafe = false
  for (const record of records) {
    if (record.total && rules.excluded) {
      result.skippedTotals++
      result.audit.push({ source: record, reason: '汇总行' })
      continue
    }
    const { key, cells } = record
    for (const v of scatter ? [key, ...cells] : cells) {
      if (v.issue === '空白') result.blanks++
      else if (v.numeric === undefined) result.errors++
      if (v.converted) result.converted++
    }
    if (!validKey(key)) {
      invalidX++
      result.omitted++
      result.audit.push({ source: record, reason: '横坐标无效' })
      continue
    }
    if (rules.completeOnly && cells.some((c) => c.numeric === undefined)) {
      result.omitted++
      result.audit.push({ source: record, reason: '缺测整行排除' })
      continue
    }
    const values = cells.map((c) => scalar(c, rules.y.interpretation))
    if (scatter && !values.some((v) => v !== null)) {
      result.omitted++
      result.audit.push({ source: record, reason: '无可用数值对' })
      continue
    }
    if (scatter) keys.push(key)
    const x = scatter ? scalar(key, rules.x.interpretation)! : rows.length
    const fallback = !scatter && (!clean(key.display) || key.issue === '错误')
    const label = fallback ? '第 ' + (record.row + 1) + ' 行' : clean(key.display)
    if (fallback) result.fallback++
    else if (!scatter && used.has(label)) duplicate++
    used.add(label)
    for (const [j, value] of values.entries())
      if (value !== null) {
        selected.push(cells[j])
        counts[j]++
        result.points++
      }
    for (const n of [...values, x])
      if (n !== null && (!Number.isFinite(n) || Math.abs(n) > 1e50 || (n !== 0 && Math.abs(n) < 1e-48)))
        unsafe = true
    const point = { row: record.row, label, x, values, spread: [] }
    rows.push(point)
    result.audit.push({ source: record, point, fallback })
  }
  if (!result.points)
    issues.push(
      scatter
        ? '没有可用的数值对。横坐标和数值系列应是同一行的数字。'
        : '选中区域没有可绘制的数值，请检查表头和数据列。',
    )
  else {
    const empty = series.filter((_, i) => !counts[i])
    if (empty.length)
      issues.push('下列系列没有可用值，请检查或取消勾选。「' + empty.map((s) => s.name).join('」「') + '」')
  }
  if (unsafe) issues.push('选中数值超出制图所支持的数量级，请先换算单位。')
  if (scatter && result.points > 8000) issues.push('散点超过 8000 个。请缩小范围，当前没有抽样或截断。')
  if ((rules.kind === 'bars' || rules.kind === 'columns') && rows.length > 60)
    issues.push('分类超过 60 个，柱状图和条形图难以辨认。请缩小范围或改用折线图。')
  if (source.stale) notices.push('当前透视报表可能已过期或有修改。按表中现有值绘图，请先核对或刷新。')
  if (duplicate) notices.push('有 ' + duplicate + ' 个重名类别，按原表顺序分别保留。')
  if (scatter) {
    const pairs = new Set<string>()
    for (const row of rows)
      for (const value of row.values) if (value !== null) pairs.add(row.x + '|' + value)
    if (pairs.size < result.points)
      notices.push('有 ' + (result.points - pairs.size) + ' 个数值对与其他点坐标重合，保留真实位置。')
  }
  if (result.fallback) notices.push('有 ' + result.fallback + ' 个类别为空或有误，已用原表行号标明。')
  if (result.blanks + result.errors) {
    const action = rules.completeOnly
      ? '缺测行整体排除。'
      : scatter
        ? '按系列分别排除无效数值对。'
        : rules.kind === 'line'
          ? '缺失处断线，保留原位置。'
          : '缺测位置留空。'
    notices.push('空白 ' + result.blanks + ' 格，非数值或错误 ' + result.errors + ' 格。' + action)
  }
  if (invalidX) notices.push('横坐标无效 ' + invalidX + ' 行，无法形成数值对。')
  if (rules.kind === 'line' && counts.some((n) => n < 2) && result.points)
    notices.push('单个观测值仅标点，不连接折线。')
  const x = scatter
    ? unitFor([source.key], keys, rules.x, '横轴', issues, notices)
    : { title: clean(rules.x.title) || source.key.name, unit: '', percent: false }
  const y = unitFor(metrics, selected, rules.y, '数值轴', issues, notices)
  const errorNote = uncertainty(result, series, metrics, y, rules)
  if (result.converted) notices.push('有 ' + result.converted + ' 个数字文本按数值读取，原单元格不变。')
  if (!issues.length)
    result.data = {
      kind: rules.kind,
      series,
      rows,
      x,
      y,
      origin: source.name + ' · ' + source.range,
      errorNote,
    }
  return result
}
