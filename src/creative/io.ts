import {
  Box3,
  Color,
  LoadingManager,
  Material,
  Matrix3,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
} from 'three'
import { ModelGraph, triple, type Imports, type Piece } from './geometry'
import {
  emptyScene,
  MAX_PARTS,
  MAX_SOURCE,
  part,
  safeTitle,
  type Asset,
  type SceneData,
  type Lens,
} from './scene'
import { parseScene } from './parse'
import { visibleScene } from './bounds'
import type { Detail } from './detail'

export type Opened = { scene: SceneData; imports: Imports }

function encode(data: Uint8Array) {
  const arr: string[] = []
  for (let i = 0; i < data.length; i += 8192) arr.push(String.fromCharCode(...data.subarray(i, i + 8192)))
  return btoa(arr.join(''))
}
function binary(data: string) {
  const text = atob(data)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

function localOnly() {
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (
      /^blob:|^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp));base64,/i.test(
        url,
      )
    )
      return url
    throw new Error('此模型依赖外部资源，请使用已内嵌资源的 GLB。')
  })
  return manager
}

function inspectGlb(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = (at: number) => view.getUint32(at, true)
  if (
    bytes.length < 24 ||
    u32(0) !== 0x46546c67 ||
    u32(4) !== 2 ||
    u32(8) !== bytes.length ||
    u32(16) !== 0x4e4f534a ||
    u32(12) > bytes.length - 20
  ) {
    throw new Error('请选择完整的 glTF 2.0 二进制文件。')
  }
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + u32(12))))
  const resources = [...(meta.buffers ?? []), ...(meta.images ?? [])]
  if (resources.some((item) => item.uri && !/^data:/i.test(item.uri)))
    throw new Error('只支持内嵌纹理和缓冲区的 GLB。')
  if (
    (meta.accessors ?? []).some((item: { count: number }) => item.count > 2_000_000) ||
    (meta.nodes?.length ?? 0) > 3000 ||
    (meta.images?.length ?? 0) > 128
  )
    throw new Error('此 GLB 过于复杂，请先简化模型。')
  if (meta.skins?.length) throw new Error('暂不支持骨骼蒙皮。请先导出静态网格。')
}

async function loadObject(asset: Asset): Promise<Object3D> {
  if (asset.kind === 'glb') {
    const bytes = binary(asset.data)
    inspectGlb(bytes)
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    return (await new GLTFLoader(localOnly()).parseAsync(bytes.buffer, '')).scene
  }
  const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js')
  const loader = new OBJLoader(localOnly())
  if (asset.mtl) {
    const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js')
    const basic = asset.mtl
      .split(/\r?\n/)
      .filter((line) => /^\s*(?:newmtl|k[adse]|d|tr|ns|ni|illum)\s+/i.test(line))
      .join('\n')
    loader.setMaterials(new MTLLoader(localOnly()).parse(basic, ''))
  }
  return loader.parse(asset.data)
}

export function disposeImports(imports: Imports) {
  const paints = new Set<Material>()
  const maps = new Set<Texture>()
  for (const pieces of imports.values())
    for (const piece of pieces) {
      piece.shapes.dispose()
      for (const material of Array.isArray(piece.paint) ? piece.paint : [piece.paint]) paints.add(material)
    }
  for (const material of paints) {
    for (const value of Object.values(material)) if (value instanceof Texture) maps.add(value)
    material.dispose()
  }
  for (const texture of maps) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close()
  }
}

async function pieces(asset: Asset): Promise<Piece[]> {
  const root = await loadObject(asset)
  root.updateMatrixWorld(true)
  const list: Piece[] = []
  let facets = 0
  root.traverseVisible((item) => {
    if (!(item instanceof Mesh) || !item.geometry.attributes.position) return
    if ('isInstancedMesh' in item && item.isInstancedMesh) throw new Error('请先把实例模型转换为独立网格。')
    facets += Math.floor((item.geometry.index?.count ?? item.geometry.attributes.position.count) / 3)
    if (facets > 600_000 || list.length >= MAX_PARTS - 1)
      throw new Error('请把静态网格简化到 60 万个三角面和 649 个部件以内。')
    const geo = item.geometry.clone().applyMatrix4(item.matrixWorld)
    if (item.matrixWorld.determinant() < 0) {
      if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i))
      const index = geo.index!
      for (let i = 0; i + 2 < index.count; i += 3) {
        const temp = index.getX(i)
        index.setX(i, index.getX(i + 2))
        index.setX(i + 2, temp)
      }
    }
    if (!geo.attributes.normal) geo.computeVertexNormals()
    geo.computeBoundingBox()
    const box = geo.boundingBox!
    if (box.isEmpty()) return
    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    if (![...center.toArray(), ...size.toArray()].every((n) => Number.isFinite(n) && Math.abs(n) < 100000))
      throw new Error('网格坐标无效，请重新导出。')
    geo.translate(-center.x, -center.y, -center.z)
    const paint = item.material as Material | Material[]
    const primary = Array.isArray(paint) ? paint[0] : paint
    const color =
      primary && 'color' in primary && primary.color instanceof Color ? primary.color : new Color('#9aafc3')
    list.push({
      shapes: geo,
      paint,
      color: '#' + color.getHexString(),
      name: item.name || '网格 ' + (list.length + 1),
      position: triple(center),
      size: triple(size.max(new Vector3(0.0001, 0.0001, 0.0001))),
    })
  })
  if (!list.length) throw new Error('模型中未找到可见的三角面。')
  return list
}

export async function loadImports(scene: SceneData): Promise<Imports> {
  const result: Imports = new Map()
  try {
    for (const asset of scene.assets) result.set(asset.id, await pieces(asset))
    for (const node of scene.parts)
      if (node.kind === 'mesh' && !result.get(node.asset!)?.[node.meshIndex!]) {
        throw new Error('项目中的网格编号无效。')
      }
    return result
  } catch (error) {
    disposeImports(result)
    throw error
  }
}

export function fitCamera(bounds: Box3, previous?: Lens): Lens {
  const center = bounds.isEmpty() ? new Vector3() : bounds.getCenter(new Vector3())
  const diameter = Math.max(0.25, bounds.getSize(new Vector3()).length())
  const fov = previous?.fov ?? 34
  const distance = (diameter * 0.59) / Math.tan((fov * Math.PI) / 360)
  const direction = previous
    ? new Vector3(...previous.position).sub(new Vector3(...previous.target))
    : new Vector3(1, 0.62, 1.5)
  if (!direction.length()) direction.set(1, 0.62, 1.5)
  return {
    position: triple(center.clone().add(direction.setLength(distance))),
    target: triple(center),
    fov,
    orthographic: previous?.orthographic ?? false,
  }
}

// Read the OBJ + MTL pair we export directly in memory. Archive entries never become paths.
async function openObjArchive(file: File): Promise<Opened> {
  const { unzipSync } = await import('fflate')
  let model = '',
    material = ''
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (!/\.(obj|mtl)$/i.test(entry.name) || entry.name.includes('__MACOSX/')) return false
      const mesh = /\.obj$/i.test(entry.name)
      if (mesh ? model : material) throw new Error('请选择只含一个 OBJ 和一份可选 MTL 的压缩包。')
      if (entry.originalSize > (mesh ? 14 : 2) * 1024 * 1024)
        throw new Error('压缩包内的模型过大，请先精简网格。')
      if (mesh) model = entry.name
      else material = entry.name
      return true
    },
  })
  if (!model || !files[model]) throw new Error('此 ZIP 中没有 OBJ 文件。')
  const title = file.name.replace(/(?:\.obj)?\.zip$/i, '')
  const pair = [new File([Uint8Array.from(files[model])], title + '.obj')]
  if (material && files[material]) pair.push(new File([Uint8Array.from(files[material])], title + '.mtl'))
  return openFiles(pair)
}

export async function openFiles(files: File[]): Promise<Opened> {
  const file = files.find((item) => /\.(?:glb|obj|json|ly3d|zip)$/i.test(item.name))
  if (!file) throw new Error('请选择 GLB、OBJ、OBJ 压缩包或灵元场景文件。')
  if (file.size > MAX_SOURCE) throw new Error('模型源文件不能超过 24 MiB。')
  if (/\.zip$/i.test(file.name)) return openObjArchive(file)
  if (/\.(?:json|ly3d)$/i.test(file.name)) {
    const scene = parseScene(await file.text(), true)
    return { scene, imports: await loadImports(scene) }
  }
  const glb = /\.glb$/i.test(file.name)
  const mtl = files.find((item) => /\.mtl$/i.test(item.name))
  if (file.size > 14 * 1024 * 1024 || (mtl?.size ?? 0) > 2 * 1024 * 1024)
    throw new Error('导入的模型请控制在 14 MiB 内，MTL 在 2 MiB 内。')
  const name = file.name.replace(/\.[^.]+$/, '')
  const asset: Asset = {
    id: crypto.randomUUID(),
    name,
    kind: glb ? 'glb' : 'obj',
    data: glb ? encode(new Uint8Array(await file.arrayBuffer())) : await file.text(),
    mtl: !glb && mtl ? await mtl.text() : undefined,
  }
  const scene = emptyScene(name)
  const group = part('group', { name })
  scene.assets = [asset]
  const meshes = await pieces(asset)
  const bounds = new Box3()
  scene.parts = [
    group,
    ...meshes.map((piece, meshIndex) => {
      const geo = piece.shapes
      geo.computeBoundingBox()
      bounds.union(geo.boundingBox!.clone().translate(new Vector3(...piece.position)))
      return part('mesh', {
        name: piece.name,
        parent: group.id,
        position: piece.position,
        size: piece.size,
        color: piece.color,
        asset: asset.id,
        meshIndex,
        originalMaterial: true,
      })
    }),
  ]
  scene.camera = fitCamera(bounds)
  return { scene, imports: new Map([[asset.id, meshes]]) }
}

class ObjWriter {
  #encoder = new TextEncoder()
  #lines: string[] = []
  #chunks: Uint8Array[] = []
  push(line: string) {
    this.#lines.push(line)
    if (this.#lines.length >= 2048) this.#flush()
  }
  #flush() {
    if (!this.#lines.length) return
    this.#chunks.push(this.#encoder.encode(this.#lines.join('\n') + '\n'))
    this.#lines = []
  }
  bytes() {
    this.#flush()
    const data = new Uint8Array(this.#chunks.reduce((n, chunk) => n + chunk.length, 0))
    let offset = 0
    for (const chunk of this.#chunks) {
      data.set(chunk, offset)
      offset += chunk.length
    }
    this.#chunks = []
    return data
  }
}

export function objBundle(root: Object3D, name: string) {
  const output = new ObjWriter()
  output.push('# Lingyuan Studio')
  output.push('mtllib ' + name + '.mtl')
  const mts: string[] = []
  const colors = new Map<Material, string>()
  const fixed = (v: number) => Number(v.toPrecision(9))
  function addMaterial(value: Material) {
    const known = colors.get(value)
    if (known) return known
    const id = 'paint_' + (colors.size + 1)
    colors.set(value, id)
    const material = value as MeshStandardMaterial
    const color = (material.color ?? new Color('#cccccc')).clone().convertLinearToSRGB()
    const light = (material.emissive ?? new Color(0))
      .clone()
      .multiplyScalar(material.emissiveIntensity ?? 0)
    const shine = fixed(0.08 + (material.metalness ?? 0) * 0.7)
    mts.push(
      'newmtl ' + id,
      'Kd ' + color.toArray().map(fixed).join(' '),
      'Ke ' + light.toArray().map(fixed).join(' '),
      'Ks ' + [shine, shine, shine].join(' '),
      'Ns ' + Math.round((1 - (material.roughness ?? 0.7)) * 500),
      'd ' + fixed(material.opacity),
      'illum 2',
      '',
    )
    return id
  }
  let vertices = 0,
    normals = 0,
    uvs = 0,
    serial = 0
  const vector = new Vector3()
  root.updateMatrixWorld(true)
  root.traverseVisible((item) => {
    if (!(item instanceof Mesh)) return
    const geometry = item.geometry
    const { position, normal, uv } = geometry.attributes
    const matrix = new Matrix3().getNormalMatrix(item.matrixWorld)
    output.push('o ' + String(++serial) + '_' + safeTitle(item.name).replace(/\s/g, '_'))
    for (let i = 0; i < position.count; i++) {
      vector.fromBufferAttribute(position, i).applyMatrix4(item.matrixWorld)
      output.push('v ' + vector.toArray().map(fixed).join(' '))
    }
    if (normal)
      for (let i = 0; i < normal.count; i++) {
        vector.fromBufferAttribute(normal, i).applyNormalMatrix(matrix)
        output.push('vn ' + vector.toArray().map(fixed).join(' '))
      }
    if (uv)
      for (let i = 0; i < uv.count; i++) output.push('vt ' + fixed(uv.getX(i)) + ' ' + fixed(uv.getY(i)))
    const corner = (i: number) => {
      const index = (geometry.index?.getX(i) ?? i) + 1
      return (
        String(vertices + index) +
        (uv || normal
          ? '/' + (uv ? String(uvs + index) : '') + (normal ? '/' + (normals + index) : '')
          : '')
      )
    }
    const total = geometry.index?.count ?? position.count
    const groups =
      Array.isArray(item.material) && geometry.groups.length
        ? geometry.groups
        : [{ start: 0, count: total, materialIndex: 0 }]
    const flipped = item.matrixWorld.determinant() < 0
    for (const group of groups) {
      const material = Array.isArray(item.material)
        ? (item.material[group.materialIndex ?? 0] ?? item.material[0])
        : item.material
      output.push('usemtl ' + addMaterial(material))
      for (let i = group.start; i + 2 < Math.min(total, group.start + group.count); i += 3) {
        output.push('f ' + [i, flipped ? i + 2 : i + 1, flipped ? i + 1 : i + 2].map(corner).join(' '))
      }
    }
    vertices += position.count
    normals += normal?.count ?? 0
    uvs += uv?.count ?? 0
  })
  return {
    [name + '.obj']: output.bytes(),
    [name + '.mtl']: new TextEncoder().encode(mts.join('\n')),
  }
}
export async function exportAsset(
  scene: SceneData,
  imports: Imports,
  type: 'glb' | 'obj' | 'animation',
  level: Detail = 0,
  clipId?: string,
) {
  const graph = new ModelGraph()
  try {
    const source = type === 'animation' ? visibleScene(scene) : scene
    graph.sync(source, imports, level)
    if (!graph.stats().objects) throw new Error('没有可导出的可见部件。')
    if (type === 'obj') {
      const { zipSync } = await import('fflate')
      return zipSync(objBundle(graph.root, 'scene'), { level: 3 })
    }
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
    const animations =
      type === 'animation' ? (await import('./motion-export')).exportClips(source, graph, clipId) : []
    const data = await new GLTFExporter().parseAsync(graph.root, {
      binary: true,
      animations,
      onlyVisible: true,
      trs: true,
      maxTextureSize: 2048,
    })
    if (!(data instanceof ArrayBuffer)) throw new Error('未能生成 GLB 文件。')
    return new Uint8Array(data)
  } finally {
    graph.dispose()
  }
}
