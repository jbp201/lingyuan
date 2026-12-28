import {
  emptyScene,
  MAX_PARTS,
  MAX_SOURCE,
  part,
  shapes,
  type Asset,
  type Kind,
  type Part,
  type SceneData,
  type Vec3,
} from './scene'
import { readPath, readProfile } from './curve-data'
import { readClips } from './motion'

type Row = Record<string, unknown>
function fields(input: unknown): Row {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('场景属性应是 JSON 对象。')
  return input as Row
}
function word(input: unknown, fallback: string) {
  return typeof input === 'string' && input.trim() ? input.trim().slice(0, 100) : fallback
}
function flag(input: unknown, fallback: boolean) {
  return typeof input === 'boolean' ? input : fallback
}
function number(input: unknown, fallback: number, min: number, max: number) {
  if (input == null) return fallback
  if (typeof input !== 'number' || !Number.isFinite(input) || input < min || input > max)
    throw new Error(`参数需要介于 ${min} 和 ${max} 之间。`)
  return input
}
function vector(input: unknown, fallback: Vec3, min = -1_000_000, max = 1_000_000): Vec3 {
  if (input == null) return fallback
  if (!Array.isArray(input) || input.length !== 3 || !input.every((item) => typeof item === 'number'))
    throw new Error('坐标、角度和尺寸需要 3 个数值。')
  return input.map((n) => number(n, 0, min, max)) as Vec3
}
function tint(input: unknown, fallback: string) {
  if (input == null) return fallback
  if (typeof input !== 'string' || !/^#[\da-f]{6}$/i.test(input))
    throw new Error('颜色应使用 #RRGGBB 格式。')
  return input
}
function identifier(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 100 || /[\p{Cc}]/u.test(value))
    throw new Error('对象标识符无效。')
  return value
}
function readAsset(value: unknown): Asset {
  const row = fields(value)
  if ((row.kind !== 'glb' && row.kind !== 'obj') || typeof row.data !== 'string' || !row.data.length)
    throw new Error('项目内嵌模型无效。')
  return {
    id: identifier(row.id),
    kind: row.kind,
    data: row.data,
    name: word(row.name, '导入模型'),
    mtl: typeof row.mtl === 'string' ? row.mtl : undefined,
  }
}
function readPart(value: unknown, assets: Asset[]): Part {
  const row = fields(value)
  if (
    typeof row.kind !== 'string' ||
    (!Object.hasOwn(shapes, row.kind) && row.kind !== 'group' && row.kind !== 'mesh')
  ) {
    throw new Error('未知几何体。请选择内置部件或导入本地模型。')
  }
  const node = part(row.kind as Kind)
  const original = node.kind === 'mesh'
  const asset = original ? identifier(row.asset) : undefined
  if (original && !assets.some((entry) => entry.id === asset)) throw new Error('项目缺少内嵌网格。')
  return {
    ...node,
    id: row.id == null ? node.id : identifier(row.id),
    name: word(row.name, node.name),
    parent: row.parent ? identifier(row.parent) : undefined,
    position: vector(row.position, node.position),
    rotation: vector(row.rotation, node.rotation),
    scale: vector(row.scale, node.scale, 0.0001, 10000),
    size: vector(row.size, node.size, 0.0001, 100000),
    color: tint(row.color, node.color),
    opacity: number(row.opacity, node.opacity, 0, 1),
    metalness: number(row.metalness, node.metalness, 0, 1),
    roughness: number(row.roughness, node.roughness, 0, 1),
    glow: number(row.glow, node.glow, 0, 8),
    flat: flag(row.flat, node.flat),
    sides: Math.floor(
      number(row.sides, node.sides, node.kind === 'gem' ? 0 : 3, node.kind === 'gem' ? 3 : 64),
    ),
    top: number(row.top, node.top, 0, 3),
    radius: number(row.radius, node.radius, node.kind === 'pipe' ? 0.001 : 0, 0.5),
    ...(node.kind === 'lathe' && row.profile != null ? { profile: readProfile(row.profile) } : {}),
    ...(node.kind === 'pipe' && row.path != null ? { path: readPath(row.path) } : {}),
    hidden: flag(row.hidden, false),
    locked: flag(row.locked, false),
    ...(original
      ? {
          asset,
          meshIndex: Math.floor(number(row.meshIndex, 0, 0, MAX_PARTS)),
          originalMaterial: flag(row.originalMaterial, true),
        }
      : {}),
  }
}

export function validateHierarchy(parts: Part[]): void {
  if (parts.length > MAX_PARTS) throw new Error('场景最多支持 ' + MAX_PARTS + ' 个对象。')
  const index = new Map(parts.map((item) => [item.id, item]))
  if (index.size !== parts.length) throw new Error('每个对象应有唯一的 id。')
  for (const item of parts) {
    let current = item
    const path = new Set([item.id])
    while (current.parent) {
      if (path.has(current.parent) || path.size > 20) throw new Error('层级出现循环或层数过多。')
      const folder = index.get(current.parent)
      if (!folder || folder.kind !== 'group') throw new Error(item.name + ' 的父对象不是有效分组。')
      path.add(folder.id)
      current = folder
    }
  }
}

export function parseScene(value: unknown, allowAssets = false): SceneData {
  if (typeof value === 'string') {
    if (value.length > MAX_SOURCE) throw new Error('项目文件超过容量限制。')
    const raw = value
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
    try {
      value = JSON.parse(raw)
    } catch {
      throw new Error('未能解析场景 JSON，请检查括号、引号和逗号。')
    }
  }
  const row = fields(value)
  if ((row.format && row.format !== 'lingyuan.scene') || (row.version && row.version !== 1))
    throw new Error('当前版本无法打开此格式的项目。')
  if (!Array.isArray(row.parts) || row.parts.length > MAX_PARTS)
    throw new Error('请提供包含不超过 650 个对象的 parts 数组。')
  if (Array.isArray(row.assets) && row.assets.length && (!allowAssets || row.assets.length > 24))
    throw new Error('内嵌网格请使用本机项目文件导入。')
  const assets = Array.isArray(row.assets) ? row.assets.map(readAsset) : []
  if (new Set(assets.map((asset) => asset.id)).size !== assets.length) throw new Error('内嵌模型标识重复。')
  const parts = row.parts.map((value) => readPart(value, assets))
  validateHierarchy(parts)
  const animations = readClips(row.animations, parts)
  const base = emptyScene(word(row.title, '新场景'))
  const light = fields(row.lighting ?? {})
  const lens = fields(row.camera ?? {})
  const camera = {
    position: vector(lens.position, base.camera.position),
    target: vector(lens.target, base.camera.target),
    fov: number(lens.fov, base.camera.fov, 12, 95),
    orthographic: flag(lens.orthographic, false),
  }
  if (Math.hypot(...camera.position.map((x, i) => x - camera.target[i])) < 0.001)
    throw new Error('相机与目标位置过近。')
  return {
    ...base,
    ...(animations?.length ? { animations } : {}),
    parts,
    assets,
    camera,
    lighting: {
      background: tint(light.background, base.lighting.background),
      sun: tint(light.sun, base.lighting.sun),
      power: number(light.power, base.lighting.power, 0, 10),
      ambient: number(light.ambient, base.lighting.ambient, 0, 6),
      azimuth: number(light.azimuth, base.lighting.azimuth, -360, 360),
      elevation: number(light.elevation, base.lighting.elevation, 5, 90),
      shadows: flag(light.shadows, true),
      grid: flag(light.grid, false),
    },
  }
}
