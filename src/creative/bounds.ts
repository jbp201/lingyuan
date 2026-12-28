import { Box3, Mesh, Object3D, Vector3 } from 'three'
import { branchFlag, descendants, type SceneData, type Vec3 } from './scene'
import { ModelGraph, triple, type Imports } from './geometry'
import { pruneClips } from './motion'

// Transform actual vertices. Rotating a precomputed local box overestimates a sloped surface.
export function visibleBounds(object: Object3D) {
  object.updateWorldMatrix(true, true)
  const box = new Box3()
  const point = new Vector3()
  object.traverseVisible((child) => {
    if (!(child instanceof Mesh)) return
    const { position } = child.geometry.attributes
    const index = child.geometry.index
    for (let i = 0, n = index?.count ?? position.count; i < n; i++) {
      point.fromBufferAttribute(position, index?.getX(i) ?? i).applyMatrix4(child.matrixWorld)
      box.expandByPoint(point)
    }
  })
  return box
}

export function visibleScene(scene: SceneData, ids?: string[]): SceneData {
  const wanted = ids ? new Set(ids.flatMap((id) => [...descendants(scene.parts, id)])) : undefined
  const index = new Map(scene.parts.map((p) => [p.id, p]))
  const keep = new Set<string>()
  for (const p of scene.parts) {
    if (p.kind === 'group' || (wanted && !wanted.has(p.id)) || branchFlag(p, scene.parts, 'hidden'))
      continue
    keep.add(p.id)
    let parent = p.parent
    while (parent && !keep.has(parent)) {
      keep.add(parent)
      parent = index.get(parent)?.parent
    }
  }
  const parts = scene.parts.filter((p) => keep.has(p.id))
  const assets = scene.assets.filter((a) => parts.some((p) => p.asset === a.id))
  return { ...scene, parts, assets, animations: pruneClips(scene.animations, keep, true) }
}

export function measure(scene: SceneData, imports: Imports) {
  const graph = new ModelGraph()
  try {
    graph.sync(scene, imports)
    return visibleBounds(graph.root)
  } finally {
    graph.dispose()
  }
}

export type Pivot = 'world' | 'base' | 'center'
export function offsetModel(scene: SceneData, box: Box3, pivot: Pivot, meter: number) {
  if (box.isEmpty()) throw new Error('没有可见的几何体，请检查所选部件或隐藏状态。')
  const offset = pivot === 'world' ? new Vector3() : box.getCenter(new Vector3())
  if (pivot === 'base') offset.y = box.min.y
  const parts = scene.parts.map((part) => {
    if (part.parent) return part
    const location = new Vector3(...part.position).sub(offset).multiplyScalar(meter)
    const position: Vec3 = [location.x, location.y, location.z]
    const scale: Vec3 = [part.scale[0] * meter, part.scale[1] * meter, part.scale[2] * meter]
    return { ...part, position, scale }
  })
  // The static parent scale converts every child's local units. Only root offsets
  // need conversion here. Pivot translation belongs solely to the base pose.
  const roots = new Set(parts.filter((p) => !p.parent).map((p) => p.id))
  const animations =
    meter === 1
      ? scene.animations
      : scene.animations?.map((clip) => ({
          ...clip,
          tracks: clip.tracks.map((track) =>
            roots.has(track.part)
              ? {
                  ...track,
                  keys: track.keys.map((key) => ({
                    ...key,
                    offset: key.offset.map((n) => n * meter) as Vec3,
                  })),
                }
              : track,
          ),
        }))
  return { scene: { ...scene, parts, animations }, offset: triple(offset) }
}
