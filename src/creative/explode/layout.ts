import { Box3, Vector3 } from 'three'
import type { Vec3 } from '../scene'
import type { Inventory, Unit } from './catalogue'

export const layouts = {
  cross: '分向展开',
  radial: '沿中心放射',
  y: 'Y 轴分层',
  x: 'X 轴分列',
  z: 'Z 轴分列',
} as const
export type Layout = keyof typeof layouts
export const directions = {
  '+X': [1, 0, 0],
  '-X': [-1, 0, 0],
  '+Y': [0, 1, 0],
  '-Y': [0, -1, 0],
  '+Z': [0, 0, 1],
  '-Z': [0, 0, -1],
} satisfies Record<string, Vec3>
export type Direction = keyof typeof directions
export type Tuning = {
  fixed?: boolean
  direction?: Direction
  distance?: number
  together?: boolean
}
export type Arrangement = {
  anchor?: string
  layout: Layout
  gap: number
  order: string[]
  tuning: Map<string, Tuning>
  sequence: 'smart' | 'single' | 'together'
  pace: 'slow' | 'normal' | 'fast'
}
export type Travel = {
  unit: Unit
  fixed: '' | '锁定' | '基准' | '留在原位'
  tuning: Tuning
  direction: string
  delta: Vector3
  endBox: Box3
  step: number
  start: number
  end: number
}
export const defaults = (): Arrangement => ({
  layout: 'cross',
  gap: 8,
  order: [],
  tuning: new Map(),
  sequence: 'smart',
  pace: 'normal',
})

function bestAxis(vector: Vector3): Direction {
  const { x, y, z } = vector
  const max = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
  if (max === Math.abs(y)) return y >= 0 ? '+Y' : '-Y'
  if (max === Math.abs(x)) return x >= 0 ? '+X' : '-X'
  return z >= 0 ? '+Z' : '-Z'
}
function aim(layout: Layout, anchor: Unit, mid: Vector3, unit: Unit, span: number, fallback: Direction) {
  const fromOrigin = unit.center.clone().sub(anchor.center)
  const radial = unit.center.clone().sub(mid)
  if (layout === 'radial') {
    const v = radial.length() > span * 0.001 ? radial : fromOrigin
    if (v.length() > span * 0.001) return { direction: '放射', vector: v.normalize() }
  }
  let direction: Direction
  if (layout === 'cross' || layout === 'radial') {
    // Nested housings often share a centre. Fan them sideways instead of
    // stacking every coincident group on one very long vertical rail.
    const vertical = axial(radial)
    const size = unit.box.getSize(new Vector3())
    const flatLayer =
      vertical && Math.abs(radial.y) > span * 0.025 && size.y < 0.62 * Math.max(size.x, size.z)
    direction =
      !flatLayer && radial.length() < span * (vertical ? 0.16 : 0.045) ? fallback : bestAxis(radial)
  } else {
    direction = ((fromOrigin[layout] < -span * 1e-6 ? '-' : '+') + layout.toUpperCase()) as Direction
  }
  return { direction, vector: new Vector3(...directions[direction]) }
}
function axial(v: Vector3) {
  return Math.abs(v.y) > Math.max(Math.abs(v.x), Math.abs(v.z)) * 2
}

/** Distances for which the translated first AABB intersects the other box.
 * These are broad phase tests; holes and surface geometry are deliberately not inferred. */
function interval(a: Box3, b: Box3, vector: Vector3, margin: number) {
  let enter = -Infinity,
    exit = Infinity
  for (const key of ['x', 'y', 'z'] as const) {
    const v = vector[key]
    const low = b.min[key] - margin - a.max[key]
    const high = b.max[key] + margin - a.min[key]
    if (low > high) return
    if (Math.abs(v) < 1e-15) {
      if (low > 0 || high < 0) return
      continue
    }
    enter = Math.max(enter, (v > 0 ? low : high) / v)
    exit = Math.min(exit, (v > 0 ? high : low) / v)
    if (enter > exit) return
  }
  return { enter, exit }
}

/** Find the first free position along this ray. The intervals can overlap;
 * stepping out of just the closest box would put the part inside its neighbour. */
function freeDistance(unit: Unit, vector: Vector3, placed: Box3[], gap: number) {
  const stops = []
  for (const box of placed) {
    const span = interval(unit.box, box, vector, gap)
    if (span && span.exit >= gap) stops.push(span)
  }
  stops.sort((a, b) => a.enter - b.enter)
  // Give even a floating or already separated part a visible stroke.
  let t = gap * 1.45
  for (const span of stops) {
    if (span.enter > t) break
    t = Math.max(t, span.exit + gap * 1e-6)
  }
  return t
}

export function arrange(inventory: Inventory, settings: Arrangement) {
  const { units, box } = inventory
  const span = box.getSize(new Vector3()).length() || 1
  const mid = box.getCenter(new Vector3())
  const gap = (span * settings.gap) / 100
  const anchor = units.find((u) => u.id === settings.anchor) ?? units.find((u) => u.blocked) ?? units[0]
  const fixed: Travel[] = []
  const moving: Travel[] = []
  for (const unit of units) {
    const tuning = settings.tuning.get(unit.id) ?? {}
    const reason = unit === anchor ? '基准' : unit.blocked ? '锁定' : tuning.fixed ? '留在原位' : ''
    const row: Travel = {
      unit,
      tuning,
      fixed: reason,
      step: 0,
      start: 0,
      end: 0,
      direction: '',
      delta: new Vector3(),
      endBox: unit.box.clone(),
    }
    ;(reason ? fixed : moving).push(row)
  }
  const distance = (u: Travel) => u.unit.center.distanceToSquared(anchor.center)
  // Placement order is independent of playback order. Reordering steps
  // must never silently reposition an already composed end pose.
  const placed = fixed.map((row) => row.endBox)
  const fan: Direction[] = ['+X', '-X', '+Z', '-Z']
  let near = 0
  for (const row of [...moving].sort((a, b) => distance(a) - distance(b))) {
    const { unit, tuning } = row
    const fallback = fan[near % fan.length]
    const axis = tuning.direction
    const target = axis
      ? { direction: axis, vector: new Vector3(...directions[axis]) }
      : aim(settings.layout, anchor, mid, unit, span, fallback)
    if (target.direction === fallback) near++
    const travel = tuning.distance ?? freeDistance(unit, target.vector, placed, gap)
    row.direction = target.direction
    row.delta.copy(target.vector).multiplyScalar(travel)
    row.endBox.translate(row.delta)
    placed.push(row.endBox)
  }
  const order = new Map(settings.order.map((id, i) => [id, i]))
  moving.sort(
    (a, b) =>
      (order.get(a.unit.id) ?? Infinity) - (order.get(b.unit.id) ?? Infinity) || distance(b) - distance(a),
  )
  const batch =
    settings.sequence === 'together'
      ? moving.length
      : settings.sequence === 'single'
        ? 1
        : Math.ceil(moving.length / 30)
  let step = 0,
    inStep = 0
  for (const row of moving) {
    if (!step || !(row.tuning.together ?? inStep < batch)) {
      step++
      inStep = 0
    }
    inStep++
    row.step = step
  }
  return { anchor, span, gap, fixed, moving, steps: step, all: [...moving, ...fixed] }
}

export interface Review {
  endPairs: number
  pathPairs: number
  byUnit: Map<string, { end: number; path: number; firstEnd?: string; firstPath?: string }>
  examples: { a: string; b: string; kind: '终点' | '途中' }[]
}
/** Compare both actors in relative coordinates when they travel at the
 * same time. For sequential steps, the earlier part stays at its endpoint.
 * Initial nesting and fixed/fixed pairs are not reported as new crossings. */
export function inspect(all: Travel[], span: number): Review {
  const byUnit: Review['byUnit'] = new Map()
  const examples: Review['examples'] = []
  let endPairs = 0,
    pathPairs = 0
  const epsilon = span * 1e-8
  const intersects = (a: Box3, b: Box3) =>
    a.min.x < b.max.x - epsilon &&
    a.max.x > b.min.x + epsilon &&
    a.min.y < b.max.y - epsilon &&
    a.max.y > b.min.y + epsilon &&
    a.min.z < b.max.z - epsilon &&
    a.max.z > b.min.z + epsilon
  const crosses = (a: Box3, b: Box3, v: Vector3) => {
    if (intersects(a, b)) return false
    const times = interval(a, b, v, -epsilon)
    return !!times && times.enter < 1 && times.exit > 0
  }
  const relative = new Vector3()
  for (let i = 0; i < all.length; i++) {
    const a = all[i]
    if (!a.step) continue
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j]
      const end = intersects(a.endBox, b.endBox)
      const path =
        !end &&
        (a.step === b.step
          ? crosses(a.unit.box, b.unit.box, relative.subVectors(a.delta, b.delta))
          : crosses(a.unit.box, b.unit.box, a.delta) ||
            (!!b.step && crosses(b.unit.box, a.endBox, b.delta)))
      if (!end && !path) continue
      for (const [row, other] of [
        [a, b],
        [b, a],
      ]) {
        const entry = byUnit.get(row.unit.id) ?? { end: 0, path: 0 }
        if (end) {
          entry.end++
          entry.firstEnd ??= other.unit.code
        } else {
          entry.path++
          entry.firstPath ??= other.unit.code
        }
        byUnit.set(row.unit.id, entry)
      }
      if (end) endPairs++
      else pathPairs++
      if (examples.length < 12)
        examples.push({ a: a.unit.code, b: b.unit.code, kind: end ? '终点' : '途中' })
    }
  }
  return { endPairs, pathPairs, byUnit, examples }
}
