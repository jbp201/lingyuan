import { groupsOf, included, limits, type Project } from './model'

export const groupActions = {
  add: '补充关联',
  replace: '改为指定标识',
  remove: '移除指定标识',
  clear: '取消归组',
}
export type GroupAction = keyof typeof groupActions

/** A report may describe multiple studies. No inferred title/author matches
 * participate in these links, and a change cannot alter the screening verdict. */
export function assign(p: Project, selection: Set<string>, action: GroupAction, input: string) {
  if (!selection.size) throw new Error('请先选择要归组的纳入报告。')
  const eligible = new Set(included(p).map((r) => r.code))
  const ids = groupsOf(input)
  if (action !== 'clear' && !ids.length) throw new Error('请指定至少一个研究标识。')
  if (ids.some((id) => id.length > limits.study)) throw new Error('标识过长。')
  const rows = { ...p.work.rows }
  let changed = 0
  for (const code of selection) {
    if (!eligible.has(code)) throw new Error(code + ' 已不在纳入范围。请刷新后重试。')
    const before = groupsOf(rows[code]?.study)
    const value =
      action === 'add'
        ? [...new Set([...before, ...ids])]
        : action === 'remove'
          ? before.filter((id) => !ids.includes(id))
          : action === 'replace'
            ? ids
            : []
    const next = value.join('、')
    if (next.length > limits.study) throw new Error(code + ' 的标识总长度超过上限，请精简。')
    if (next === before.join('、')) continue
    rows[code] = { ...rows[code], study: next || undefined }
    changed++
  }
  if (!changed) throw new Error('所选报告的关联没有变化，请核对研究标识。')
  return { project: { ...p, work: { ...p.work, rows } }, changed }
}
