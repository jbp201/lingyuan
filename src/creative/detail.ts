import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import type { Part, Vec3 } from './scene'

export type Detail = 0 | 1 | 2
export const levels = [0, 1, 2] as const
export const levelNames = ['原始', '中等', '轻量'] as const

export function radial(node: Part, level: Detail) {
  const n = node.sides
  if (!level) return n
  if (node.kind === 'gem') return Math.max(0, n - level)
  if (n <= 8) return n
  // Keep silhouettes with few corners deliberate and preserve the cardinal axes on round profiles.
  return Math.min(n, Math.max(8, Math.round((n * (level === 1 ? 0.7 : 0.42)) / 4) * 4))
}

/** A single straight bevel replaces the rounded patches at the coarsest level.
 * Six central faces, twelve edge strips and eight corner triangles retain the support planes.
 */
export function beveledBox(size: Vec3, radius: number) {
  const points: number[] = [],
    tex: number[] = []
  const half = size.map((edge) => edge / 2)
  const inset = Math.min(...size) * radius * (2 - Math.SQRT2)
  const directions = [-1, 1]
  function vertex(axis: number, sign: Vec3) {
    const point = new Vector3()
    for (let i = 0; i < 3; i++) point.setComponent(i, sign[i] * (half[i] - (axis === i ? 0 : inset)))
    return point
  }
  function polygon(v: Vector3[]) {
    const normal = new Vector3().subVectors(v[1], v[0]).cross(new Vector3().subVectors(v[2], v[0]))
    if (normal.dot(v[0]) < 0) v.reverse()
    for (let i = 1; i + 1 < v.length; i++) {
      for (const index of [0, i, i + 1]) {
        const p = v[index]
        points.push(p.x, p.y, p.z)
        tex.push(index === 1 || index === 2 ? 1 : 0, index >= 2 ? 1 : 0)
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3,
      k = (i + 2) % 3
    for (const s of directions) {
      const quad = [
        [1, 1],
        [1, -1],
        [-1, -1],
        [-1, 1],
      ].map(([a, b]) => {
        const signs: Vec3 = [0, 0, 0]
        signs[i] = s
        signs[j] = a
        signs[k] = b
        return vertex(i, signs)
      })
      polygon(quad)
      for (const t of directions) {
        const low: Vec3 = [-1, -1, -1],
          high: Vec3 = [1, 1, 1]
        low[i] = high[i] = s
        low[j] = high[j] = t
        polygon([vertex(i, low), vertex(j, low), vertex(j, high), vertex(i, high)])
      }
    }
  }
  for (const x of directions)
    for (const y of directions)
      for (const z of directions) {
        polygon([0, 1, 2].map((i) => vertex(i, [x, y, z])))
      }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
  mesh.setAttribute('uv', new Float32BufferAttribute(tex, 2))
  mesh.computeVertexNormals()
  return mesh
}
