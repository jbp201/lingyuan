import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from 'three'
import type { Part } from './scene'
import { readPath, readProfile } from './curve-data'
import type { Detail } from './detail'

type Ring = {
  center: Vector3
  axis: Vector3
  point: (angle: number) => Vector3
  normal: (angle: number) => Vector3
  v: number
}

// A duplicated seam lets U wrap from 1 to 0 without interpolating through a texture.
// Each cap has its own vertices for flat normals and planar UVs, with no collapsed pole faces.
function sweep(rings: Ring[], sides: number) {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  function vertex(p: Vector3, n: Vector3, u: number, v: number) {
    positions.push(p.x, p.y, p.z)
    normals.push(n.x, n.y, n.z)
    uv.push(u, v)
  }
  for (const [row, ring] of rings.entries()) {
    for (let i = 0; i <= sides; i++) {
      const angle = ((i % sides) * Math.PI * 2) / sides
      vertex(ring.point(angle), ring.normal(angle), i / sides, ring.v)
      if (row && i) {
        const a = (row - 1) * (sides + 1) + i - 1,
          b = a + sides + 1
        indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  for (const top of [false, true]) {
    const ring = rings[top ? rings.length - 1 : 0]
    const normal = ring.axis.clone().multiplyScalar(top ? 1 : -1)
    const center = positions.length / 3
    vertex(ring.center, normal, 0.5, 0.5)
    for (let i = 0; i < sides; i++) {
      const angle = (i * Math.PI * 2) / sides
      vertex(ring.point(angle), normal, 0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle))
      const left = center + 1 + i,
        right = center + 1 + ((i + 1) % sides)
      if (top) indices.push(center, left, right)
      else indices.push(center, right, left)
    }
  }
  const shape = new BufferGeometry()
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3))
  shape.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  shape.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  shape.setIndex(indices)
  return shape
}

export function turned(node: Part) {
  const profile = readProfile(node.profile)
  const axis = new Vector3(0, 1, 0)
  const normals = profile.slice(1).map(([r, y], i) => {
    const [pr, py] = profile[i]
    return new Vector3(y - py, (pr - r) * 0.5, 0).normalize()
  })
  const rings = profile.map(([r, v], i): Ring => {
    const slope = (normals[i - 1] ?? normals[i])
      .clone()
      .add(normals[i] ?? normals[i - 1])
      .normalize()
    return {
      center: new Vector3(0, v - 0.5, 0),
      axis,
      v,
      point: (a) => new Vector3(Math.sin(a) * r * 0.5, v - 0.5, Math.cos(a) * r * 0.5),
      normal: (a) => new Vector3(Math.sin(a) * slope.x, slope.y, Math.cos(a) * slope.x),
    }
  })
  return sweep(rings, node.sides).scale(...node.size)
}

export function bentTube(node: Part, level: Detail = 0) {
  const points = readPath(node.path).map((p) =>
    new Vector3(...p).multiply(new Vector3(...node.size)).multiplyScalar(0.5),
  )
  const path = new CatmullRomCurve3(points, false, 'centripetal')
  const steps = points.length === 2 ? 1 : (points.length - 1) * [7, 5, 3][level]
  const { tangents, normals, binormals } = path.computeFrenetFrames(steps, false)
  const rings = path.getSpacedPoints(steps).map((center, i): Ring => {
    const normal = (a: number) =>
      normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(binormals[i], Math.sin(a))
    return {
      center,
      axis: tangents[i],
      v: i / steps,
      normal,
      point: (a) => center.clone().addScaledVector(normal(a), node.radius),
    }
  })
  return sweep(rings, node.sides)
}
