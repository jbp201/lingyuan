import { curveDefaults, type ProfilePoint } from './curve-data'
import { copyTracks, pruneClips, type MotionClip } from './motion'

export type Vec3 = [number, number, number]
export const shapes = {
  box: '长方体',
  rounded: '圆角体',
  sphere: '球体',
  gem: '晶石',
  cylinder: '圆柱',
  cone: '圆锥',
  dome: '穹顶',
  torus: '圆环',
  capsule: '胶囊',
  wedge: '斜坡',
  arch: '拱门',
  lathe: '车削体',
  pipe: '曲线管',
} as const
export type Shape = keyof typeof shapes
export type Kind = Shape | 'group' | 'mesh'
export type ToolMode = 'orbit' | 'translate' | 'rotate' | 'scale'
export type ViewSide = 'iso' | 'front' | 'top' | 'right'

export interface Transform {
  position: Vec3
  rotation: Vec3
  scale: Vec3
}
export interface Finish {
  color: string
  roughness: number
  metalness: number
  opacity: number
  glow: number
  flat: boolean
}
export interface Part extends Transform, Finish {
  id: string
  name: string
  kind: Kind
  parent?: string
  size: Vec3
  sides: number
  radius: number
  top: number
  hidden: boolean
  locked: boolean
  asset?: string
  meshIndex?: number
  originalMaterial?: boolean
  profile?: ProfilePoint[]
  path?: Vec3[]
}
export interface Asset {
  id: string
  name: string
  kind: 'glb' | 'obj'
  data: string
  mtl?: string
}
export interface Lens {
  position: Vec3
  target: Vec3
  fov: number
  orthographic: boolean
}
export interface Lighting {
  background: string
  sun: string
  power: number
  ambient: number
  azimuth: number
  elevation: number
  shadows: boolean
  grid: boolean
}
export interface SceneData {
  format: 'lingyuan.scene'
  version: 1
  title: string
  parts: Part[]
  camera: Lens
  lighting: Lighting
  assets: Asset[]
  animations?: MotionClip[]
}
export type CreativeRequest =
  { id: string; title?: string; json: string } | { id: string; projectId: string }
export type SaveFile = (name: string, mime: string, bytes: Uint8Array) => Promise<void>
export interface CreativeProps {
  scope: string
  saveFile: SaveFile
  generate: (prompt: string) => void
  request?: CreativeRequest
  onConsumed?: () => void
}
export const MAX_PARTS = 650
export const MAX_SOURCE = 24 * 1024 * 1024
export const defaultLighting: Lighting = {
  background: '#dce5ee',
  sun: '#fff2d8',
  power: 3.1,
  ambient: 1.5,
  azimuth: -38,
  elevation: 48,
  shadows: true,
  grid: false,
}

export function emptyScene(title = '未命名场景'): SceneData {
  return {
    format: 'lingyuan.scene',
    version: 1,
    title,
    parts: [],
    assets: [],
    camera: { position: [7, 5.5, 9], target: [0, 1, 0], fov: 34, orthographic: false },
    lighting: { ...defaultLighting },
  }
}

export function part(kind: Kind, values: Partial<Part> = {}): Part {
  const group = kind === 'group'
  return {
    id: crypto.randomUUID(),
    name: group ? '新建分组' : kind === 'mesh' ? '导入网格' : shapes[kind],
    position: [0, group ? 0 : 0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    size: [1, 1, 1],
    color: '#a5b9d0',
    roughness: 0.58,
    metalness: 0.08,
    opacity: 1,
    glow: 0,
    flat: kind === 'gem',
    sides: kind === 'gem' ? 0 : 24,
    top: 1,
    radius: kind === 'torus' ? 0.12 : 0.095,
    hidden: false,
    locked: false,
    ...curveDefaults(kind),
    ...values,
    kind,
  }
}

export function descendants(parts: Part[], id: string): Set<string> {
  const ids = new Set([id])
  for (let i = 0; i < parts.length; i++) {
    const size = ids.size
    for (const node of parts) if (node.parent && ids.has(node.parent)) ids.add(node.id)
    if (size === ids.size) break
  }
  return ids
}

export function branchFlag(node: Part, parts: Part[], flag: 'locked' | 'hidden'): boolean {
  let current: Part | undefined = node
  while (current) {
    if (current[flag]) return true
    const parent: string | undefined = current.parent
    current = parent ? parts.find((item) => item.id === parent) : undefined
  }
  return false
}

export function cloneBranch(scene: SceneData, source: string): { scene: SceneData; id: string } {
  const branch = descendants(scene.parts, source)
  if (branch.size + scene.parts.length > MAX_PARTS) throw new Error('复制后对象超过场景容量。')
  const ids = new Map([...branch].map((id) => [id, crypto.randomUUID()]))
  const made = scene.parts
    .filter((node) => branch.has(node.id))
    .map((node): Part => {
      const copy = {
        ...node,
        id: ids.get(node.id)!,
        parent: node.parent ? (ids.get(node.parent) ?? node.parent) : undefined,
      }
      if (node.id === source) {
        copy.name = node.name + ' 副本'
        copy.position = [node.position[0] + 0.45, node.position[1], node.position[2] + 0.28]
      }
      return copy
    })
  return {
    scene: { ...scene, parts: [...scene.parts, ...made], animations: copyTracks(scene.animations, [ids]) },
    id: ids.get(source)!,
  }
}

export function dropBranch(scene: SceneData, id: string): SceneData {
  const ids = descendants(scene.parts, id)
  const parts = scene.parts.filter((node) => !ids.has(node.id))
  return {
    ...scene,
    parts,
    animations: pruneClips(scene.animations, new Set(parts.map((p) => p.id))),
    assets: scene.assets.filter((asset) => parts.some((node) => node.asset === asset.id)),
  }
}

export function replacePart(scene: SceneData, id: string, change: Partial<Part>): SceneData {
  return { ...scene, parts: scene.parts.map((node) => (node.id === id ? { ...node, ...change } : node)) }
}

export function safeTitle(title: string): string {
  return (
    title
      .trim()
      .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
      .slice(0, 96) || '灵元场景'
  )
}
