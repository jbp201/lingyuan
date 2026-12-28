import { Euler, Quaternion, Vector3, type Box3 } from 'three'
import {
  branchFlag,
  descendants,
  MAX_PARTS,
  part,
  replacePart,
  type Part,
  type SceneData,
  type Vec3,
} from './scene'
import { measure, visibleBounds, visibleScene } from './bounds'
import { ModelGraph, triple, type Imports } from './geometry'
import { validateHierarchy } from './parse'
import { copyTracks, type MotionClip } from './motion'

type Axis = 'x' | 'y' | 'z'
type Plane = 'xz' | 'xy' | 'yz'
type Anchor = 'min' | 'center' | 'max'
export type Pattern = {
  kind: 'line' | 'grid' | 'ring'
  axis: Axis
  plane: Plane
  count: number
  rows: number
  step: number
  pitch: number
  radius: number
  arc: number
  first: number
  rise: number
  follow: boolean
  group: boolean
}
export type Contact = {
  target: string
  axis: Axis
  self: Anchor
  other: Anchor
  gap: number
  centered: boolean
}
export type Placement = {
  parts: Part[]
  animations?: MotionClip[]
  preview: SceneData
  selected: string
  summary: string
}

const planes = { xz: ['x', 'z', 'y', -1], xy: ['x', 'y', 'z', 1], yz: ['y', 'z', 'x', 1] } as const
const rad = Math.PI / 180
const toVec = (v: Vec3) => new Vector3(...v)
function location(p: Vector3): Vec3 {
  if (![p.x, p.y, p.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6))
    throw new Error('目标坐标超出场景范围。')
  return [p.x, p.y, p.z]
}

export function footprint(scene: SceneData, origin: Part, imports: Imports) {
  const ids = descendants(scene.parts, origin.id)
  const parts = scene.parts
    .filter((p) => ids.has(p.id))
    .map((p): Part => (p === origin ? { ...p, parent: undefined, position: [0, 0, 0] } : p))
  return measure({ ...scene, parts }, imports)
}

/** Fit a branch's real footprint in the parent frame, including an off-center pivot. */
export function spacing(pattern: Pattern, bounds: Box3): Pattern {
  if (bounds.isEmpty()) return pattern
  const [u, v] = planes[pattern.plane]
  const size = bounds.getSize(new Vector3())
  const adjust = (distance: number) => Math.min(10000, Math.max(0.001, Math.ceil(distance * 1080) / 1000))
  const intervals = Math.abs(pattern.arc) === 360 && pattern.rise === 0 ? pattern.count : pattern.count - 1
  const halfAngle = Math.abs(Math.sin((pattern.arc * rad) / (intervals * 2)))
  const extent = (axis: Axis) => Math.max(Math.abs(bounds.min[axis]), Math.abs(bounds.max[axis]))
  return {
    ...pattern,
    step: adjust(pattern.kind === 'line' ? size[pattern.axis] : size[u]),
    pitch: adjust(size[v]),
    radius: halfAngle > 0.0001 ? adjust(Math.hypot(extent(u), extent(v)) / halfAngle) : pattern.radius,
  }
}

export function initialPattern(item: Part): Pattern {
  const width = Math.max(0.1, item.size[0] * item.scale[0])
  return {
    kind: 'line',
    axis: 'x',
    plane: 'xz',
    count: 4,
    rows: 2,
    step: Math.min(10000, width * 1.18),
    pitch: Math.min(10000, item.size[2] * item.scale[2] * 1.18),
    radius: Math.min(10000, width * 1.25),
    arc: 360,
    first: 0,
    rise: 0,
    follow: true,
    group: true,
  }
}

function pose(origin: Part, p: Pattern, index: number) {
  const position = toVec(origin.position)
  let rotation = origin.rotation
  if (p.kind === 'line') position[p.axis] += p.step * index
  else {
    const [u, v, axis, sign] = planes[p.plane]
    if (p.kind === 'grid') {
      position[u] += (index % p.count) * p.step
      position[v] += Math.floor(index / p.count) * p.pitch
    } else {
      // A closed loop has no repeated endpoint. A partial arc includes its final angle.
      const intervals = Math.abs(p.arc) === 360 && p.rise === 0 ? p.count : p.count - 1
      const turn = (p.arc * rad * index) / intervals
      const start = p.first * rad
      position[u] += p.radius * (Math.cos(start + turn) - Math.cos(start))
      position[v] += p.radius * (Math.sin(start + turn) - Math.sin(start))
      position[axis] += p.rise * index
      if (p.follow && index) {
        const normal = new Vector3()
        normal[axis] = 1
        const q = new Quaternion().setFromAxisAngle(normal, turn * sign)
        const [x, y, z] = origin.rotation
        q.multiply(new Quaternion().setFromEuler(new Euler(x * rad, y * rad, z * rad)))
        rotation = triple(new Euler().setFromQuaternion(q), 1 / rad)
      }
    }
  }
  return { position: location(position), rotation }
}

function available(item: Part, scene: SceneData) {
  if (branchFlag(item, scene.parts, 'locked')) throw new Error('请先解锁选中对象及其所属组。')
  if (branchFlag(item, scene.parts, 'hidden')) throw new Error('请先显示选中对象及其所属组。')
}

export function repeat(scene: SceneData, origin: Part, p: Pattern): Placement {
  available(origin, scene)
  const count = p.count * (p.kind === 'grid' ? p.rows : 1)
  if (!Number.isInteger(count) || count < 2 || count > 128)
    throw new Error('每次阵列需要 2 至 128 份，包含原件。')
  if (p.kind === 'ring' ? !p.arc || !(p.radius > 0) : !p.step || (p.kind === 'grid' && !p.pitch))
    throw new Error('请设置非零间距，环形阵列需要正半径和非零角度。')
  const branch = descendants(scene.parts, origin.id)
  const total = scene.parts.length + branch.size * (count - 1) + Number(p.group)
  if (total > MAX_PARTS) throw new Error(`需要 ${total} 个图层，超过 ${MAX_PARTS} 个上限，请减小数量。`)
  const prototype = scene.parts.filter((n) => branch.has(n.id))
  if (!prototype.some((n) => n.kind !== 'group' && !branchFlag(n, scene.parts, 'hidden')))
    throw new Error('分组内没有可见部件。')
  const poses = Array.from({ length: count }, (_, i) => pose(origin, p, i))
  // Re-parent to the common center without changing the original's world transform.
  const pivot = poses.reduce((sum, p) => sum.add(toVec(p.position)), new Vector3()).divideScalar(count)
  const folder = p.group
    ? part('group', {
        name: (origin.name + ' · 阵列').slice(0, 100),
        parent: origin.parent,
        position: location(pivot),
      })
    : undefined
  const main = (i: number): Partial<Part> => {
    const transform = poses[i]
    return folder
      ? { ...transform, parent: folder.id, position: location(toVec(transform.position).sub(pivot)) }
      : transform
  }
  const parts = scene.parts.map((n) => (n === origin && folder ? { ...n, ...main(0) } : n))
  if (folder) parts.push(folder)
  const roots = [origin.id]
  const copies: Map<string, string>[] = []
  for (let i = 1; i < count; i++) {
    const ids = new Map(prototype.map((n) => [n.id, crypto.randomUUID()]))
    copies.push(ids)
    for (const n of prototype) {
      const id = ids.get(n.id)
      if (!id) throw new Error('缺失阵列对象。')
      if (n === origin) {
        roots.push(id)
        parts.push({ ...n, id, ...main(i), name: origin.name.slice(0, 93) + ' ' + (i + 1) })
      } else {
        parts.push({ ...n, id, parent: n.parent ? ids.get(n.parent) : undefined })
      }
    }
  }
  validateHierarchy(parts)
  const animations = copyTracks(scene.animations, copies)
  return {
    parts,
    animations,
    preview: visibleScene({ ...scene, parts, animations }, folder ? [folder.id] : roots),
    selected: folder?.id ?? origin.id,
    summary: `${count} 份 · 新增 ${total - scene.parts.length} 个图层 · 共 ${total} / ${MAX_PARTS}`,
  }
}

export function targets(scene: SceneData, origin: Part) {
  const exclude = descendants(scene.parts, origin.id)
  let parent = origin.parent
  while (parent) {
    exclude.add(parent)
    parent = scene.parts.find((n) => n.id === parent)?.parent
  }
  return visibleScene(scene).parts.filter((n) => !exclude.has(n.id))
}

function anchor(box: Box3, key: Anchor, axis: Axis) {
  return (key === 'center' ? box.getCenter(new Vector3()) : box[key])[axis]
}

export function place(scene: SceneData, imports: Imports, origin: Part, options: Contact): Placement {
  available(origin, scene)
  const { target, self, other, axis, gap, centered } = options
  const model = new ModelGraph()
  try {
    if (!target || !targets(scene, origin).some((n) => n.id === target))
      throw new Error('需要另一个可见部件或分组作为参照。')
    const pair = visibleScene(scene, [origin.id, target])
    model.sync(pair, imports)
    const moving = model.objects.get(origin.id)
    const fixed = model.objects.get(target)
    if (!moving?.parent || !fixed) throw new Error('无法贴合空分组。')
    const a = visibleBounds(moving),
      b = visibleBounds(fixed)
    const delta = centered ? b.getCenter(new Vector3()).sub(a.getCenter(new Vector3())) : new Vector3()
    delta[axis] = anchor(b, other, axis) - anchor(a, self, axis) + gap
    // The contact planes live in world space. Invert the full parent matrix, including scale.
    const world = moving.getWorldPosition(new Vector3()).add(delta)
    const position = location(moving.parent.worldToLocal(world))
    const next = replacePart(scene, origin.id, { position })
    return {
      parts: next.parts,
      preview: replacePart(pair, origin.id, { position }),
      selected: origin.id,
      summary:
        '世界位移  ' +
        triple(delta)
          .map((n, i) => 'XYZ'[i] + ' ' + Number(n.toFixed(5)))
          .join('   ·   '),
    }
  } finally {
    model.dispose()
  }
}
