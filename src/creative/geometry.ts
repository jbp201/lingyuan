import {
  BufferGeometry,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Part, SceneData, Transform, Vec3 } from './scene'
import { turned, bentTube } from './curves'
import { beveledBox, radial, type Detail } from './detail'

const deg = Math.PI / 180
export function triple(vector: { x: number; y: number; z: number }, factor = 1): Vec3 {
  const value = (n: number) => Math.round(n * factor * 1e6) / 1e6
  return [value(vector.x), value(vector.y), value(vector.z)]
}
export function setTransform(target: Object3D, part: Transform) {
  target.position.fromArray(part.position)
  const [x, y, z] = part.rotation
  target.rotation.set(x * deg, y * deg, z * deg)
  target.scale.fromArray(part.scale)
  target.updateMatrix()
}
export function readTransform(target: Object3D): Transform {
  return {
    position: triple(target.position),
    rotation: triple(target.rotation, 1 / deg),
    scale: triple(target.scale),
  }
}

export function relativeTransform(child: Object3D, parent: Object3D): Transform {
  child.updateWorldMatrix(true, false)
  parent.updateWorldMatrix(true, false)
  const local = new Matrix4().copy(parent.matrixWorld).invert().multiply(child.matrixWorld)
  const object = new Object3D()
  local.decompose(object.position, object.quaternion, object.scale)
  object.updateMatrix()
  if (object.matrix.elements.some((value, i) => Math.abs(value - local.elements[i]) > 0.0005)) {
    throw new Error('父级含不等比缩放，无法无损移动。请先统一父级缩放。')
  }
  return readTransform(object)
}

export function between(
  start: Vec3,
  end: Vec3,
  diameter: number,
): Pick<Part, 'position' | 'rotation' | 'size'> {
  const a = new Vector3(...start),
    b = new Vector3(...end)
  const direction = b.clone().sub(a)
  const height = direction.length()
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize())
  return {
    position: triple(a.lerp(b, 0.5)),
    rotation: triple(new Euler().setFromQuaternion(q), 1 / deg),
    size: [diameter, height, diameter],
  }
}

function profile(kind: 'arch' | 'wedge', radius: number, level: Detail): BufferGeometry {
  const outline = new Shape()
  if (kind === 'wedge') {
    outline.moveTo(-0.5, -0.5)
    outline.lineTo(0.5, -0.5)
    outline.lineTo(-0.5, 0.5)
    outline.closePath()
  } else {
    const r = Math.min(0.46, Math.max(0.08, 0.5 - radius))
    outline.moveTo(-0.5, -0.5)
    outline.lineTo(-0.5, 0)
    outline.absarc(0, 0, 0.5, Math.PI, 0, true)
    outline.lineTo(0.5, -0.5)
    outline.lineTo(r, -0.5)
    outline.lineTo(r, 0)
    outline.absarc(0, 0, r, 0, Math.PI, false)
    outline.lineTo(-r, -0.5)
    outline.closePath()
  }
  return new ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: [16, 10, 6][level] })
}

export function geometry(node: Part, level: Detail = 0): BufferGeometry {
  const [x, y, z] = node.size
  const sides = radial(node, level)
  let geo: BufferGeometry
  switch (node.kind) {
    case 'lathe':
      return turned({ ...node, sides })
    case 'pipe':
      return bentTube({ ...node, sides }, level)
    case 'box':
      return new BoxGeometry(x, y, z)
    case 'rounded':
      if (!node.radius) return new BoxGeometry(x, y, z)
      if (level === 2) return beveledBox(node.size, node.radius)
      return new RoundedBoxGeometry(x, y, z, level === 1 ? 1 : 2, Math.min(x, y, z) * node.radius)
    case 'sphere':
      geo = new SphereGeometry(0.5, sides, Math.max(4, Math.floor(sides / 2)))
      break
    case 'gem':
      geo = new IcosahedronGeometry(0.5, sides)
      break
    case 'cylinder':
      geo = new CylinderGeometry(node.top * 0.5, 0.5, 1, sides)
      break
    case 'cone':
      geo = new CylinderGeometry(0, 0.5, 1, sides)
      break
    case 'dome':
      geo = new SphereGeometry(
        0.5,
        sides,
        Math.max(4, Math.floor(sides / 3)),
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
      )
      break
    case 'capsule':
      geo = new CapsuleGeometry(0.33, 0.34, 5 - level, sides)
      break
    case 'torus': {
      const r = Math.min(0.24, Math.max(0.015, node.radius))
      geo = new TorusGeometry(0.5 - r, r, [12, 8, 6][level], Math.max(level ? 8 : 12, sides))
      break
    }
    case 'arch':
    case 'wedge':
      geo = profile(node.kind, node.radius, level)
      break
    case 'mesh':
    case 'group':
      throw new Error('此对象没有内置几何体。')
  }
  geo.computeBoundingBox()
  const size = geo.boundingBox!.getSize(new Vector3())
  return geo.center().scale(x / size.x, y / size.y, z / size.z)
}

function finish(node: Part) {
  const color = new Color(node.color)
  const material = new MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: node.glow,
    opacity: node.opacity,
    transparent: node.opacity < 1,
    depthWrite: node.opacity >= 1,
    roughness: node.roughness,
    metalness: node.metalness,
    flatShading: node.flat,
    side: DoubleSide,
  })
  material.name = 'M_' + node.color.slice(1)
  return material
}
export interface Piece {
  name: string
  position: Vec3
  size: Vec3
  shapes: BufferGeometry
  paint: Material | Material[]
  color: string
}
export type Imports = Map<string, Piece[]>

export class ModelGraph {
  readonly root = new Group()
  readonly objects = new Map<string, Object3D>()
  #shapes = new Map<string, BufferGeometry>()
  #paints = new Map<string, MeshStandardMaterial>()
  #imports = new Map<Material, Material>()

  // A viewport may draw wireframe while another graph exports the same imported materials.
  #copyMaterial(source: Material) {
    const existing = this.#imports.get(source)
    if (existing) return existing
    const copy = source.clone()
    this.#imports.set(source, copy)
    return copy
  }

  sync(scene: SceneData, imports: Imports, level: Detail = 0) {
    const used = new Set<string>()
    const geoKeys = new Set<string>()
    const paintKeys = new Set<string>()
    this.root.name = scene.title
    for (const part of scene.parts) {
      used.add(part.id)
      let object = this.objects.get(part.id)
      if (part.kind === 'group') {
        if (!(object instanceof Group)) {
          object?.removeFromParent()
          object = new Group()
        }
      } else {
        const piece = part.asset ? imports.get(part.asset)?.[part.meshIndex ?? 0] : undefined
        if (part.kind === 'mesh' && !piece) throw new Error('未能载入模型网格 ' + part.name)
        const shapeKey = [
          level,
          part.kind,
          ...part.size,
          part.top,
          part.sides,
          part.radius,
          part.flat,
          JSON.stringify(part.path ?? part.profile),
        ].join('/')
        let shape = piece?.shapes ?? this.#shapes.get(shapeKey)
        if (!shape) {
          shape = geometry(part, level)
          // OBJ and glTF do not share the viewport shader's flat-shading flag.
          if (part.flat) {
            if (shape.index) {
              const indexed = shape
              shape = indexed.toNonIndexed()
              indexed.dispose()
            }
            shape.computeVertexNormals()
          }
          this.#shapes.set(shapeKey, shape)
        }
        if (!piece) geoKeys.add(shapeKey)
        const paintKey = [
          part.color,
          part.metalness,
          part.roughness,
          part.glow,
          part.flat,
          part.opacity,
        ].join('/')
        const original = part.originalMaterial ? piece?.paint : undefined
        let paint = original
          ? Array.isArray(original)
            ? original.map((material) => this.#copyMaterial(material))
            : this.#copyMaterial(original)
          : this.#paints.get(paintKey)
        if (!paint) {
          const material = finish(part)
          paint = material
          this.#paints.set(paintKey, material)
        }
        if (!piece || !part.originalMaterial) paintKeys.add(paintKey)
        if (object instanceof Mesh) {
          object.geometry = shape
          object.material = paint
        } else {
          object?.removeFromParent()
          object = new Mesh(shape, paint)
        }
        object.castShadow = part.opacity > 0.48
        object.receiveShadow = true
      }
      object.name = part.name
      object.userData.part = part.id
      object.visible = !part.hidden
      setTransform(object, part)
      this.objects.set(part.id, object)
    }
    for (const [id, object] of this.objects) {
      if (!used.has(id)) {
        object.removeFromParent()
        this.objects.delete(id)
      }
    }
    for (const item of scene.parts) {
      const object = this.objects.get(item.id)!
      const parent = item.parent ? this.objects.get(item.parent)! : this.root
      if (object.parent !== parent) parent.add(object)
    }
    this.root.updateMatrixWorld(true)
    for (const [key, value] of this.#shapes)
      if (!geoKeys.has(key)) {
        value.dispose()
        this.#shapes.delete(key)
      }
    for (const [key, value] of this.#paints)
      if (!paintKeys.has(key)) {
        value.dispose()
        this.#paints.delete(key)
      }
  }

  stats() {
    let triangles = 0,
      objects = 0
    this.root.traverseVisible((object) => {
      if (!(object instanceof Mesh)) return
      objects++
      const geo = object.geometry
      triangles += Math.floor((geo.index?.count ?? geo.attributes.position.count) / 3)
    })
    return { triangles, objects }
  }

  dispose() {
    this.root.clear()
    for (const geo of this.#shapes.values()) geo.dispose()
    for (const paint of this.#paints.values()) paint.dispose()
    for (const imported of this.#imports.values()) imported.dispose()
    this.#imports.clear()
    this.#shapes.clear()
    this.#paints.clear()
    this.objects.clear()
  }
}
