import { units, type Unit as LengthUnit } from '../asset-package'
import { MAX_PARTS } from '../scene'
import { FPS } from '../motion'
import { inventory, type Catalogue, type Inventory, type Selection } from './catalogue'
import { defaults, directions, layouts, type Arrangement, type Tuning } from './layout'
import { paces, plan, type Plan } from './plan'

export interface Stock {
  code: string
  memo: string
}
export interface Notes {
  unit: LengthUnit
  guides: Map<string, string>
  stock: Map<string, Stock>
}
export interface Recipe {
  selection: Selection
  settings: Arrangement
  notes: Notes
}
export function start(selection: Selection): Recipe {
  return { selection, settings: defaults(), notes: { unit: 'm', guides: new Map(), stock: new Map() } }
}

export function encode(plan: Plan, recipe: Recipe) {
  const { selection, settings, notes } = recipe
  const { inventory: inv } = plan
  // Keep the delivery limited to this cut. Changing the scope must not export
  // annotations, identifiers or overrides left over from another branch.
  const nodes = new Set(inv.scene.parts.map((p) => p.id))
  const data = {
    format: 'lingyuan.explode',
    version: 1,
    title: inv.title,
    unit: notes.unit,
    selection: {
      scope: selection.scope,
      depth: selection.depth,
      expanded: selection.expanded.filter((id) => nodes.has(id)),
      links: selection.links?.map(({ id, name, members }) => ({ id, name, members })),
    },
    layout: settings.layout,
    gap: settings.gap,
    sequence: settings.sequence,
    pace: settings.pace,
    anchor: plan.anchor?.id,
    structure: structure(inv),
    fps: FPS,
    expandedFrame: plan.spread,
    endFrame: plan.total,
    units: plan.all.map(({ unit, tuning, fixed, step, start, end, delta }) => ({
      id: unit.id,
      code: unit.code,
      name: unit.part.name,
      quantity: unit.pieces.length,
      actors: unit.actors.map((actor) => actor.part.id),
      fixed: fixed || undefined,
      step,
      start,
      end,
      reassembly: step
        ? { step: plan.steps + 1 - step, start: plan.total - end, end: plan.total - start }
        : undefined,
      translation: delta.toArray(),
      tuning,
      note: notes.guides.get(unit.id) || undefined,
    })),
    items: inv.items.map(({ sample, pieces, code }) => ({
      code,
      name: sample.part.name,
      size: sample.size,
      quantity: pieces.length,
      stock: notes.stock.get(sample.signature),
      instances: pieces.map((p) => ({
        id: p.part.id,
        unit: inv.owner.get(p.part.id)?.code,
        actor: inv.actorOf.get(p.part.id)?.part.id,
      })),
    })),
    review: { end: plan.review.endPairs, path: plan.review.pathPairs },
    notice:
      'A 代表操作组件，P 按可见网格统计。位移采用世界轴，尺寸仅供模型核对，重叠提示基于包围盒。导入时按当前基础造型重新计算。',
  }
  return new TextEncoder().encode(JSON.stringify(data, null, 2))
}
function structure(inv: Inventory) {
  return inv.scene.parts.map((p) => [p.id, p.kind, p.parent ?? null])
}

const mismatch = '这份编排与当前可见图层、分组或清单不匹配，请打开原项目并检查隐藏状态。'
function invalid(): never {
  throw new Error('拆解编排格式有误，请使用从这里导出的 JSON 文件。')
}
function object(value: unknown) {
  if (!value || Array.isArray(value) || typeof value !== 'object') return invalid()
  return value as Record<string, unknown>
}
function list(value: unknown) {
  if (!Array.isArray(value) || value.length > MAX_PARTS) return invalid()
  return value as unknown[]
}
function text(value: unknown, max = 100) {
  if (typeof value !== 'string' || value.length > max || /[\p{Cc}]/u.test(value)) return invalid()
  return value
}
function key<T extends string>(value: unknown, choices: Record<T, unknown>): T {
  if (typeof value !== 'string' || !Object.hasOwn(choices, value)) return invalid()
  return value as T
}
function flag(value: unknown) {
  if (value !== undefined && typeof value !== 'boolean') return invalid()
  return value
}
function numeric(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return invalid()
  return value
}

export const importLimit = 4 * 1024 * 1024
export function decode(raw: string, data: Catalogue): Recipe {
  if (!raw || raw.length > importLimit) return invalid()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    return invalid()
  }
  const input = object(parsed)
  if (input.format !== 'lingyuan.explode' || input.version !== 1) return invalid()
  const frame = object(input.selection)
  const scope = frame.scope === undefined ? undefined : text(frame.scope)
  const expanded = list(frame.expanded).map((id) => text(id))
  const groups = new Set(data.groups.map((g) => g.part.id))
  if ((scope !== undefined && !groups.has(scope)) || expanded.some((id) => !groups.has(id)))
    throw new Error(mismatch)
  let membership = 0
  const selection: Selection = {
    scope,
    depth: key(frame.depth, { groups: true, next: true, pieces: true }),
    expanded,
    links:
      frame.links === undefined
        ? undefined
        : list(frame.links).map((value) => {
            const link = object(value)
            const members = list(link.members)
            if ((membership += members.length) > MAX_PARTS) return invalid()
            return {
              id: text(link.id),
              name: text(link.name, 48),
              members: members.map((v) => text(v)),
            }
          }),
  }
  const inv = inventory(data, selection)
  const hierarchy = list(input.structure)
  const actual = structure(inv)
  if (
    hierarchy.length !== actual.length ||
    hierarchy.some(
      (element, i) =>
        !Array.isArray(element) || element.length !== 3 || actual[i].some((n, j) => n !== element[j]),
    )
  )
    throw new Error(mismatch)
  const notes: Notes = { unit: key(input.unit, units), guides: new Map(), stock: new Map() }
  const anchor = text(input.anchor)
  const allowed = new Set(inv.units.map((unit) => unit.id))
  const order: string[] = []
  const tuning = new Map<string, Tuning>()
  if (!allowed.has(anchor)) throw new Error(mismatch)
  for (const source of list(input.units)) {
    const row = object(source),
      id = text(row.id)
    if (!allowed.delete(id)) throw new Error(mismatch)
    const param = object(row.tuning)
    tuning.set(id, {
      fixed: flag(param.fixed),
      together: flag(param.together),
      direction: param.direction === undefined ? undefined : key(param.direction, directions),
      distance: param.distance === undefined ? undefined : numeric(param.distance, 0.000001, 1000000),
    })
    order.push(id)
    if (row.note !== undefined) notes.guides.set(id, text(row.note, 160))
  }
  if (allowed.size) throw new Error(mismatch)
  const items = list(input.items)
  if (items.length !== inv.items.length) throw new Error(mismatch)
  for (const [i, value] of items.entries()) {
    const item = object(value),
      expected = inv.items[i]
    const ids = list(item.instances).map((v) => text(object(v).id))
    if (ids.length !== expected.pieces.length || ids.some((id, j) => id !== expected.pieces[j].part.id))
      throw new Error(mismatch)
    if (item.stock !== undefined) {
      const stock = object(item.stock)
      notes.stock.set(expected.sample.signature, {
        code: text(stock.code, 40),
        memo: text(stock.memo, 160),
      })
    }
  }
  const settings: Arrangement = {
    anchor,
    order,
    tuning,
    layout: key(input.layout, layouts),
    pace: key(input.pace, paces),
    sequence: key(input.sequence, { smart: true, single: true, together: true }),
    gap: numeric(input.gap, 1, 25),
  }
  // Ignore supplied translations, times and totals. Recompute them from the
  // current base, including locks. Nothing in this file is executable.
  const result = plan(inv, settings)
  if (result.problem) throw new Error(result.problem)
  return { settings, selection, notes }
}
