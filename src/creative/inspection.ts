import { BufferGeometry, Material, Mesh, Texture, Vector3, type Object3D } from 'three'
import { visibleBounds } from './bounds'
import { ModelGraph, triple, type Imports } from './geometry'
import type { SceneData } from './scene'
import { PREVIEW_FACES } from './software'

type Severity = 'error' | 'warning' | 'note'
type Finding = { severity: Severity; title: string; total: number; examples: string[] }
type MeshHealth = {
  invalid: number
  collapsed: number
  open: number
  multiple: number
  winding: number
  badNormals: number
  badUv: number
  skipped: boolean
}
const maxTopologyFaces = 100_000

function inspectShape(geometry: BufferGeometry): MeshHealth {
  const { position, normal, uv } = geometry.attributes
  const index = geometry.index
  const count = index?.count ?? position.count
  const skipped = count > maxTopologyFaces * 3 || position.count > maxTopologyFaces * 3
  const health = {
    invalid: count % 3,
    collapsed: 0,
    open: 0,
    multiple: 0,
    winding: 0,
    badNormals: 0,
    badUv: 0,
    skipped,
  }
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  const side = bounds?.getSize(new Vector3()).length() ?? 1
  const threshold = Math.max(side * 1e-6, 1e-12)
  const corner = (v: number) => Math.round(v / threshold)
  // Weld by local position only for topology checks. UV seams and split normals are intentional.
  const split = new Map<string, number>()
  const ids = new Uint32Array(skipped ? 0 : position.count)
  const point = new Vector3()
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i)
    if (!Number.isFinite(point.lengthSq())) health.invalid++
    if (!skipped) {
      const key = corner(point.x) + ',' + corner(point.y) + ',' + corner(point.z)
      const id = split.get(key) ?? split.size
      split.set(key, id)
      ids[i] = id
    }
    if (normal) {
      point.fromBufferAttribute(normal, i)
      if (!Number.isFinite(point.lengthSq()) || point.lengthSq() < 1e-12) health.badNormals++
    }
    if (uv && (!Number.isFinite(uv.getX(i)) || !Number.isFinite(uv.getY(i)))) health.badUv++
  }
  const edges = new Map<number, number>()
  const size = split.size
  function connect(x: number, y: number) {
    const id = x < y ? x * size + y : y * size + x
    const dir = x < y ? 1 : -1
    const current = edges.get(id)
    if (current === undefined) edges.set(id, dir)
    else if (Math.abs(current) === 1) edges.set(id, current === dir ? 2 : 0)
    else edges.set(id, 3)
  }
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (let i = 0; i + 2 < count; i += 3) {
    const first = index?.getX(i) ?? i,
      second = index?.getX(i + 1) ?? i + 1,
      third = index?.getX(i + 2) ?? i + 2
    if (Math.max(first, second, third) >= position.count || Math.min(first, second, third) < 0) {
      health.invalid++
      continue
    }
    a.fromBufferAttribute(position, first)
    b.fromBufferAttribute(position, second).sub(a)
    c.fromBufferAttribute(position, third).sub(a)
    if (b.cross(c).lengthSq() <= threshold ** 4) {
      health.collapsed++
      continue
    }
    if (!skipped) {
      connect(ids[first], ids[second])
      connect(ids[second], ids[third])
      connect(ids[third], ids[first])
    }
  }
  for (const state of edges.values()) {
    if (Math.abs(state) === 1) health.open++
    if (state === 2) health.winding++
    if (state === 3) health.multiple++
  }
  return health
}

export function inspectModel(root: Object3D) {
  const issues = new Map<string, Finding>()
  function report(severity: Severity, title: string, name: string, total = 1) {
    if (!total) return
    const issue: Finding = issues.get(title) ?? { severity, title, total: 0, examples: [] }
    issue.total += total
    if (name && issue.examples.length < 4 && !issue.examples.includes(name)) issue.examples.push(name)
    issues.set(title, issue)
  }
  const shapes = new Map<BufferGeometry, MeshHealth>()
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  let objects = 0,
    triangles = 0,
    vertices = 0,
    draws = 0
  const box = visibleBounds(root)
  root.traverseVisible((item) => {
    if (!(item instanceof Mesh)) return
    objects++
    const name = item.name || '未命名部件'
    const geo: BufferGeometry = item.geometry
    const { position, normal, uv } = geo.attributes
    vertices += position.count
    triangles += Math.floor((geo.index?.count ?? position.count) / 3)
    const paints: Material[] = Array.isArray(item.material) ? item.material : [item.material]
    draws += Array.isArray(item.material) ? Math.max(1, geo.groups.length) : 1
    for (const paint of paints) {
      if (materials.has(paint)) continue
      materials.add(paint)
      for (const resource of Object.values(paint)) if (resource instanceof Texture) textures.add(resource)
    }
    if (!normal) report('warning', '缺少法线的部件', name)
    if (!uv) report('note', '缺少纹理坐标的部件', name)
    if (paints.every((p) => !p.visible || p.opacity === 0)) report('warning', '材质完全透明的部件', name)
    const health = shapes.get(geo) ?? inspectShape(geo)
    shapes.set(geo, health)
    report('error', '无效坐标或三角索引', name, health.invalid)
    report('warning', '零面积或近零面积三角面', name, health.collapsed)
    report('warning', '不完整的法线数据', name, health.badNormals)
    report('warning', '无效纹理坐标', name, health.badUv)
    report('warning', '多于两面共用的边', name, health.multiple)
    report('warning', '相邻三角面绕序不一致的边', name, health.winding)
    report('note', '开放边，若需闭合请复核', name, health.open)
    if (health.skipped) report('note', '单网格规模较大，未逐边检查的部件', name)
  })
  if (!objects) report('error', '没有可见网格', '')
  if (triangles > PREVIEW_FACES) report('note', '兼容画布将简化复杂物体，实际导出保留完整网格', '')
  if (textures.size) report('note', '含原始贴图，产品图使用基础色，贴图请以 GLB 为准', '')
  return {
    objects,
    triangles,
    vertices,
    geometries: shapes.size,
    materials: materials.size,
    textures: textures.size,
    draws,
    bounds: box.isEmpty()
      ? null
      : { min: triple(box.min), max: triple(box.max), size: triple(box.getSize(new Vector3())) },
    issues: [...issues.values()].sort(
      (a, b) =>
        ['error', 'warning', 'note'].indexOf(a.severity) - ['error', 'warning', 'note'].indexOf(b.severity),
    ),
  }
}
export type AssetReport = ReturnType<typeof inspectModel>

export function inspectScene(scene: SceneData, imports: Imports) {
  const graph = new ModelGraph()
  try {
    graph.sync(scene, imports)
    return inspectModel(graph.root)
  } finally {
    graph.dispose()
  }
}
