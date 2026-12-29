import { Box3, Matrix3, Mesh, Vector3 } from 'three'
import { visibleBounds, visibleScene } from '../bounds'
import { ModelGraph, type Imports } from '../geometry'
import { shapes, type Part, type SceneData, type Vec3 } from '../scene'

/** One visible mesh contributes one occurrence, even when its geometry is reused. */
export interface Occurrence {
  part: Part
  path: string
  box: Box3
  size: Vec3
  skew: boolean
  locked: boolean
  signature: string
}
export interface Item {
  code: string
  sample: Occurrence
  pieces: Occurrence[]
}
export interface Branch {
  part: Part
  path: string
  box: Box3
  center: Vector3
  intoParent: Matrix3
  children: Branch[]
  pieces: Occurrence[]
  blocked: boolean
}
export type Catalogue = {
  scene: SceneData
  roots: Branch[]
  groups: Branch[]
  omitted: number
}
export type Unit = Branch & { id: string; code: string; actors: Branch[] }
export interface Link {
  id: string
  name: string
  members: string[]
}
export type Depth = 'groups' | 'next' | 'pieces'
export interface Selection {
  scope?: string
  depth: Depth
  expanded: string[]
  links?: Link[]
}
export interface Inventory {
  scene: SceneData
  title: string
  box: Box3
  pieces: Occurrence[]
  items: Item[]
  byPiece: Map<string, Item>
  units: Unit[]
  owner: Map<string, Unit>
  actorOf: Map<string, Branch>
  byActor: Map<string, Unit>
}

export function kindOf(p: Part) {
  return p.kind === 'mesh' ? '导入网格' : p.kind === 'group' ? '分组' : shapes[p.kind]
}

export function digits(n: number) {
  return Number(n.toPrecision(6)).toString()
}
export const dimensions = (values: Vec3) => values.map(digits).join(' × ')
export function detailOf(p: Part) {
  const segments = p.sides + ' 段'
  switch (p.kind) {
    case 'mesh':
      return '网格索引 ' + (p.meshIndex ?? 0)
    case 'cylinder':
      return segments + ' · 顶径比 ' + digits(p.top)
    case 'rounded':
      return '圆角比 ' + digits(p.radius)
    case 'lathe':
      return segments + ' · ' + (p.profile ? p.profile.length + ' 个轮廓点' : '默认轮廓')
    case 'pipe':
      return (
        segments +
        ' · 管半径 ' +
        digits(p.radius) +
        ' · ' +
        (p.path ? p.path.length + ' 个路径点' : '默认路径')
      )
    case 'arch':
    case 'torus':
      return '半径参数 ' + digits(p.radius)
    case 'gem':
      return '细分 ' + p.sides
    case 'cone':
    case 'sphere':
    case 'dome':
    case 'capsule':
      return segments
    default:
      return ''
  }
}

/** G = AᵀA retains anisotropic scaling and shear, independent of translation
 * and rigid rotation. Round only the basis values, never authored dimensions. */
function occurrence(part: Part, mesh: Mesh, path: string, locked: boolean): Occurrence {
  const box = visibleBounds(mesh)
  const geometry = mesh.geometry
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  if (!geometry.boundingBox || box.isEmpty() || ![...box.min, ...box.max].every(Number.isFinite))
    throw new Error('无法测量「' + part.name + '」，请检查顶点和层级缩放。')
  const basis = [0, 1, 2].map((i) => new Vector3().setFromMatrixColumn(mesh.matrixWorld, i))
  const lengths = basis.map((v) => v.length())
  if (lengths.some((n) => !Number.isFinite(n) || n <= 0))
    throw new Error('请检查「' + part.name + '」及上级分组的缩放。')
  const size = geometry.boundingBox.getSize(new Vector3()).multiply(new Vector3().fromArray(lengths))
  const [x, y, z] = basis.map((v) => v.normalize())
  const cosines = [x.dot(y), x.dot(z), y.dot(z)].map((n) => (Math.abs(n) < 1e-10 ? 0 : n))
  const signature = JSON.stringify([
    part.name,
    part.kind,
    part.asset,
    part.meshIndex,
    !!part.originalMaterial,
    part.size,
    part.radius,
    part.sides,
    part.top,
    part.profile,
    part.path,
    part.color.toLowerCase(),
    part.roughness,
    part.metalness,
    part.opacity,
    part.glow,
    part.flat,
    ...[...lengths, ...cosines].map((n) => Number(n.toPrecision(10))),
    Math.sign(mesh.matrixWorld.determinant()),
  ])
  return { part, path, box, size: size.toArray(), locked, skew: cosines.some(Boolean), signature }
}

export function catalogue(source: SceneData, imports: Imports): Catalogue {
  const scene = visibleScene(source)
  const children = new Map<string | undefined, Part[]>()
  const groups: Branch[] = []
  for (const part of scene.parts) {
    const peers = children.get(part.parent) ?? []
    peers.push(part)
    children.set(part.parent, peers)
  }
  const graph = new ModelGraph()
  const visit = (part: Part, path: string, inheritedLock: boolean): Branch => {
    const object = graph.objects.get(part.id)
    if (!object?.parent) throw new Error('未找到「' + part.name + '」的模型。')
    const intoParent = new Matrix3().setFromMatrix4(object.parent.matrixWorld)
    if (!Number.isFinite(intoParent.determinant()) || !intoParent.determinant())
      throw new Error('「' + part.name + '」的上级变换无法还原，请检查模型缩放。')
    intoParent.invert()
    const locked = inheritedLock || part.locked
    const label = path ? path + ' / ' + part.name : part.name
    const branch: Branch = {
      part,
      path: label,
      box: new Box3(),
      center: new Vector3(),
      intoParent,
      children: [],
      pieces: [],
      blocked: locked,
    }
    if (object instanceof Mesh) {
      branch.pieces.push(occurrence(part, object, label, locked))
    } else {
      groups.push(branch)
      branch.children = (children.get(part.id) ?? []).map((child) => visit(child, label, locked))
      branch.pieces = branch.children.flatMap((child) => child.pieces)
      branch.blocked ||= branch.children.some((c) => c.blocked)
    }
    for (const piece of branch.pieces) branch.box.union(piece.box)
    branch.box.getCenter(branch.center)
    return branch
  }
  try {
    graph.sync(scene, imports)
    const roots = (children.get(undefined) ?? []).map((p) => visit(p, '', false))
    const count = roots.reduce((n, r) => n + r.pieces.length, 0)
    const omitted = source.parts.filter((p) => p.kind !== 'group').length - count
    return { scene, roots, groups, omitted }
  } finally {
    graph.dispose()
  }
}

/** A cut across the hierarchy. A parent and a descendant must never both move. */
export function inventory(data: Catalogue, selection: Selection): Inventory {
  const scope = data.groups.find((g) => g.part.id === selection.scope)
  const scene = scope ? visibleScene(data.scene, [scope.part.id]) : data.scene
  let roots = scope?.children ?? data.roots
  while (roots.length === 1 && roots[0].children.length) roots = roots[0].children
  const box = new Box3()
  const units: Unit[] = []
  const owner = new Map<string, Unit>()
  const actorOf = new Map<string, Branch>()
  const byActor = new Map<string, Unit>()
  const cut: Branch[] = []
  const split = (node: Branch, level: number) => {
    if (
      node.children.length &&
      (selection.depth === 'pieces' ||
        (selection.depth === 'next' && level === 1) ||
        selection.expanded.includes(node.part.id))
    ) {
      for (const child of node.children) split(child, level + 1)
      return
    }
    cut.push(node)
  }
  roots.forEach((node) => split(node, 1))
  // A link is a logical translation constraint. Its members must be disjoint
  // nodes from this one cut, never a parent alongside one of its descendants.
  const available = new Map(cut.map((node) => [node.part.id, node]))
  const used = new Set(data.scene.parts.map((p) => p.id))
  const linkOf = new Map<string, Link>()
  for (const link of selection.links ?? []) {
    if (!link.id.trim() || !link.name.trim() || used.has(link.id) || link.members.length < 2)
      throw new Error('联动组的标识、名称或数量无效。')
    used.add(link.id)
    for (const id of link.members) {
      if (!available.has(id) || linkOf.has(id))
        throw new Error('联动组成员重复或不属于当前层级，请核对分组和隐藏状态。')
      linkOf.set(id, link)
    }
  }
  for (const node of cut) {
    if (byActor.has(node.part.id)) continue
    const link = linkOf.get(node.part.id)
    const actors = link ? link.members.map((id) => available.get(id)!) : [node]
    const unit: Unit = {
      ...node,
      actors,
      id: link?.id ?? node.part.id,
      code: 'A' + String(units.length + 1).padStart(2, '0'),
    }
    if (link) {
      unit.part = { ...node.part, id: link.id, name: link.name, kind: 'group' }
      unit.path = link.name
      unit.children = []
      unit.blocked = actors.some((actor) => actor.blocked)
      unit.box = actors.reduce((box, a) => box.union(a.box), new Box3())
      unit.center = unit.box.getCenter(new Vector3())
      unit.pieces = actors.flatMap((actor) => actor.pieces)
    }
    units.push(unit)
    box.union(unit.box)
    for (const actor of actors) {
      byActor.set(actor.part.id, unit)
      for (const piece of actor.pieces) {
        owner.set(piece.part.id, unit)
        actorOf.set(piece.part.id, actor)
      }
    }
  }
  // P numbers follow the original tree, independent of the user's A groups.
  const pieces = cut.flatMap((g) => g.pieces)
  const bySpec = new Map<string, Item>()
  const byPiece = new Map<string, Item>()
  for (const piece of pieces) {
    let item = bySpec.get(piece.signature)
    if (!item) {
      item = { code: 'P' + String(bySpec.size + 1).padStart(3, '0'), sample: piece, pieces: [] }
      bySpec.set(piece.signature, item)
    }
    item.pieces.push(piece)
    byPiece.set(piece.part.id, item)
  }
  return {
    scene: {
      ...scene,
      lighting: { ...scene.lighting, grid: false, shadows: false },
      animations: undefined,
    },
    title: scope?.path ?? scene.title,
    box,
    units,
    owner,
    actorOf,
    byActor,
    pieces,
    items: [...bySpec.values()],
    byPiece,
  }
}
