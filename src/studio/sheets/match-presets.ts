import { readData, writeData } from '../../core/storage'
import {
  actions,
  maxFields,
  maxKeys,
  modes,
  spaces,
  uniqueColumn,
  type Field,
  type Key,
  type Layout,
  type Plan,
} from './match-model'
import { decimal, keyNames } from './match-values'

type ByName<T> = Omit<T, 'left' | 'right'> & { left: string; right: string }
type LayoutPlan = Pick<Plan, 'spaces' | 'ignoreCase'> & { keys: ByName<Key>[]; fields: ByName<Field>[] }
export type MatchPreset = { id: string; title: string; plan: LayoutPlan }
const field = (name: unknown): name is string =>
  typeof name === 'string' && name.trim().length > 0 && name.length <= 150
const slot = (scope: string) => 'table-match/v1/' + encodeURIComponent(scope)
function valid(plan: LayoutPlan) {
  if (!plan || !Object.hasOwn(spaces, plan.spaces) || typeof plan.ignoreCase !== 'boolean') return false
  if (
    !Array.isArray(plan.keys) ||
    !plan.keys.length ||
    plan.keys.length > maxKeys ||
    !Array.isArray(plan.fields) ||
    plan.fields.length > maxFields
  )
    return false
  return (
    plan.keys.every((k) => k && field(k.left) && field(k.right) && Object.hasOwn(keyNames, k.mode)) &&
    plan.fields.every(
      (f) =>
        f &&
        field(f.right) &&
        Object.hasOwn(actions, f.action) &&
        Object.hasOwn(modes, f.mode) &&
        (f.action === 'append' ? field(f.title) : field(f.left)) &&
        typeof f.tolerance === 'string' &&
        f.tolerance.length <= 40 &&
        (f.mode !== 'number' || (decimal(f.tolerance)?.units ?? -1n) >= 0n),
    )
  )
}
export function captureLayout(plan: Plan, layout: Layout): LayoutPlan {
  function name(side: keyof Layout, column: number) {
    const value = layout[side].find((h) => h.field.column === column)?.field.header
    if (!value || !field(value) || uniqueColumn(layout[side], value) !== column)
      throw new Error('复用映射需要唯一、非空且不超过 150 字的字段名。请先检查两张表的表头。')
    return value
  }
  return {
    spaces: plan.spaces,
    ignoreCase: plan.ignoreCase,
    keys: plan.keys.map((k) => ({
      left: name('left', k.left),
      right: name('right', k.right),
      mode: k.mode,
    })),
    fields: plan.fields.map((f) => ({
      left: f.action === 'append' ? '' : name('left', f.left),
      right: name('right', f.right),
      action: f.action,
      mode: f.mode,
      title: f.action === 'append' ? f.title.trim() : '',
      tolerance: f.mode === 'number' ? f.tolerance : '0',
    })),
  }
}
export function applyLayout(saved: LayoutPlan, layout: Layout) {
  if (!valid(saved)) throw new Error('这份映射已失效，请重新设置。')
  const missing = new Set<string>()
  function bind(side: keyof Layout, text: string) {
    const index = uniqueColumn(layout[side], text)
    if (index === -1) missing.add((side === 'left' ? '主表' : '对照表') + '「' + text + '」')
    return index
  }
  const plan: Plan = {
    spaces: saved.spaces,
    ignoreCase: saved.ignoreCase,
    keys: saved.keys.map((k) => ({
      left: bind('left', k.left),
      right: bind('right', k.right),
      mode: k.mode,
    })),
    fields: saved.fields.map((f) => ({
      left: f.action === 'append' ? -1 : bind('left', f.left),
      right: bind('right', f.right),
      action: f.action,
      mode: f.mode,
      tolerance: f.tolerance,
      title: f.action === 'append' ? f.title : '',
    })),
  }
  return { plan, missing: [...missing] }
}

export async function presets(scope: string): Promise<MatchPreset[]> {
  const items = await readData<MatchPreset[]>(slot(scope), [])
  if (
    !Array.isArray(items) ||
    items.some((p) => !p || typeof p.id !== 'string' || !field(p.title) || !valid(p.plan))
  )
    throw new Error('本机映射暂时无法读取，原记录未被覆盖。仍可手动设置当前核对。')
  return items
}
async function update(scope: string, change: (items: MatchPreset[]) => MatchPreset[]) {
  const run = async () => {
    const next = change(await presets(scope))
    await writeData(slot(scope), next.length ? next : null)
    return next
  }
  return navigator.locks ? navigator.locks.request(slot(scope), run) : run()
}
export function savePreset(scope: string, title: string, plan: LayoutPlan) {
  const name = title.trim()
  if (!name || name.length > 60) throw new Error('请填写 60 字以内的映射名。')
  if (!valid(plan)) throw new Error('请先检查映射字段。')
  return update(scope, (items) => {
    if (items.length >= 30) throw new Error('本机已保存 30 份映射，请先删除不再使用的映射。')
    if (items.some((item) => item.title === name)) throw new Error('同名映射已存在，请换一个名称。')
    return [{ id: crypto.randomUUID(), title: name, plan }, ...items]
  })
}
export function removePreset(scope: string, id: string) {
  return update(scope, (items) => items.filter((p) => p.id !== id))
}
