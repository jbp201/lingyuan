import {
  BoxGeometry,
  Color,
  Matrix4,
  Mesh,
  Vector3,
  type BoxHelper,
  type Camera,
  type DirectionalLight,
  type GridHelper,
  type HemisphereLight,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Scene,
} from 'three'

type Paint = Material &
  Partial<Pick<MeshStandardMaterial, 'wireframe' | 'emissive' | 'emissiveIntensity' | 'color'>>

// A depth-buffered, flat-shaded path for Android WebViews without a WebGL 2 context.
// Proxies only exist during a preview frame. Scene geometry and model exports stay intact.
export const PREVIEW_FACES = 58_000

class Surface {
  readonly depth: Float32Array
  readonly image: ImageData
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.image = new ImageData(width, height)
    this.depth = new Float32Array(width * height)
  }

  // Scan each span once, interpolating projected depth, so large overlapping faces don't
  // pop through one another when orbiting a building or moving inside a model.
  fill(a: Vector3, b: Vector3, c: Vector3, rgb: number, alpha: number) {
    if (a.y > b.y) [a, b] = [b, a]
    if (a.y > c.y) [a, c] = [c, a]
    if (b.y > c.y) [b, c] = [c, b]
    const yStart = Math.max(0, Math.ceil(a.y - 0.5)),
      yEnd = Math.min(this.height, Math.ceil(c.y - 0.5))
    if (yStart >= yEnd) return
    const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
    if (Math.abs(area) < 0.015) return
    const dx = ((b.z - a.z) * (c.y - a.y) - (c.z - a.z) * (b.y - a.y)) / area
    const dy = ((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / area
    const left = (c.x - a.x) / (c.y - a.y)
    const first = (b.x - a.x) / (b.y - a.y)
    const last = (c.x - b.x) / (c.y - b.y)
    const { depth, width } = this
    const pixels = this.image.data
    const red = rgb >> 16,
      green = (rgb >> 8) & 255,
      blue = rgb & 255
    for (let y = yStart; y < yEnd; y++) {
      const v = y + 0.5
      const start = a.x + (v - a.y) * left
      const end = v < b.y ? a.x + (v - a.y) * first : b.x + (v - b.y) * last
      const x0 = Math.max(0, Math.ceil(Math.min(start, end) - 0.5))
      const x1 = Math.min(width, Math.ceil(Math.max(start, end) - 0.5))
      let z = a.z + dy * (v - a.y) + dx * (x0 + 0.5 - a.x)
      for (let at = y * width + x0, stop = y * width + x1; at < stop; at++, z += dx) {
        if (z <= depth[at]) continue
        depth[at] = z
        const i = at * 4
        if (alpha === 1 || !pixels[i + 3]) {
          pixels[i] = red
          pixels[i + 1] = green
          pixels[i + 2] = blue
          pixels[i + 3] = 255 * alpha
        } else {
          const combined = alpha + (1 - alpha) * (pixels[i + 3] / 255)
          const opacity = alpha / combined
          pixels[i] += (red - pixels[i]) * opacity
          pixels[i + 1] += (green - pixels[i + 1]) * opacity
          pixels[i + 2] += (blue - pixels[i + 2]) * opacity
          pixels[i + 3] = combined * 255
        }
      }
    }
  }
}

export class SoftwareViewport {
  readonly #ctx: CanvasRenderingContext2D
  readonly #box = new BoxGeometry()
  readonly #project = new Matrix4()
  readonly #local: Vector3[] = []
  readonly #screen: Vector3[] = []
  readonly #lit = new Color()
  readonly #light = new Vector3()
  readonly #normal = new Vector3()
  readonly #edge = new Vector3()
  #ratio = 1
  #wire = false
  #budget = PREVIEW_FACES
  #exact = false
  #surface?: Surface

  constructor(
    readonly domElement: HTMLCanvasElement,
    private readonly model: Object3D,
    private readonly grid: GridHelper,
    private readonly selection: BoxHelper,
    private readonly sun: DirectionalLight,
    private readonly sky: HemisphereLight,
    private readonly floor: Object3D,
  ) {
    const context = domElement.getContext('2d')
    if (!context) throw new Error('此设备无法创建本地画布。')
    this.#ctx = context
  }
  setPixelRatio(value: number) {
    this.#ratio = value
  }
  getPixelRatio() {
    return this.#ratio
  }
  setSize(width: number, height: number) {
    const w = Math.max(1, Math.round(width * this.#ratio))
    const h = Math.max(1, Math.round(height * this.#ratio))
    if (this.#surface?.width === w && this.#surface.height === h) return
    this.domElement.width = w
    this.domElement.height = h
    this.#surface = new Surface(w, h)
  }

  #projectPoint(world: Vector3, point: Vector3) {
    point.copy(world).applyMatrix4(this.#project)
    point.x = (point.x + 1) * this.domElement.width * 0.5
    point.y = (1 - point.y) * this.domElement.height * 0.5
    // Store 1 - z to retain relative precision near the far end of the frustum.
    point.z = 1 - point.z
    return point
  }

  #lines(lines: GridHelper | BoxHelper, color: string) {
    if (!lines.visible) return
    const { attributes, index } = lines.geometry
    const ctx = this.#ctx
    const p = new Vector3(),
      world = new Vector3()
    ctx.strokeStyle = color
    ctx.lineWidth = this.#ratio * (lines === this.selection ? 1.5 : 1)
    ctx.beginPath()
    let onScreen = false
    for (let i = 0; i < (index?.count ?? attributes.position.count); i++) {
      world.fromBufferAttribute(attributes.position, index?.getX(i) ?? i).applyMatrix4(lines.matrixWorld)
      this.#projectPoint(world, p)
      const visible = p.z > 0 && p.z < 2
      if (i % 2 === 0) {
        onScreen = visible
        if (visible) ctx.moveTo(p.x, p.y)
      } else if (onScreen && visible) ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
  }

  #mesh(mesh: Mesh, surface: Surface) {
    let geo = mesh.geometry
    let transform = mesh.matrixWorld
    const faces = (geo.index?.count ?? geo.attributes.position.count) / 3
    if (!this.#exact && (faces > this.#budget || geo.attributes.position.count > PREVIEW_FACES * 3)) {
      if (!geo.boundingBox) geo.computeBoundingBox()
      const bounds = geo.boundingBox!
      const size = bounds.getSize(new Vector3())
      const center = bounds.getCenter(new Vector3())
      const box = new Matrix4().makeScale(size.x, size.y, size.z).setPosition(center)
      transform = transform.clone().multiply(box)
      geo = this.#box
    } else this.#budget -= faces
    const { attributes, index } = geo
    const { position } = attributes
    // Full-resolution exports must never replace a detailed object with its bounding box.
    // Stream large meshes three vertices at a time instead of allocating millions of Vector3s.
    const streamed = position.count > PREVIEW_FACES * 3
    const project = (i: number, source: number) => {
      const world = (this.#local[i] ??= new Vector3())
      world.fromBufferAttribute(position, source).applyMatrix4(transform)
      this.#projectPoint(world, (this.#screen[i] ??= new Vector3()))
    }
    if (!streamed) for (let i = 0; i < position.count; i++) project(i, i)
    const total = index?.count ?? position.count
    const groups =
      Array.isArray(mesh.material) && geo.groups.length
        ? geo.groups
        : [{ start: 0, count: total, materialIndex: 0 }]
    const ctx = this.#ctx
    for (const group of groups) {
      const paint: Paint = Array.isArray(mesh.material)
        ? (mesh.material[group.materialIndex ?? 0] ?? mesh.material[0])
        : mesh.material
      if (!paint?.visible || paint.opacity === 0) continue
      if (paint.wireframe) {
        this.#wire = true
        ctx.beginPath()
      }
      for (let i = group.start, end = Math.min(total, group.start + group.count); i + 2 < end; i += 3) {
        let ia = index?.getX(i) ?? i,
          ib = index?.getX(i + 1) ?? i + 1,
          ic = index?.getX(i + 2) ?? i + 2
        if (streamed) {
          project(0, ia)
          project(1, ib)
          project(2, ic)
          ia = 0
          ib = 1
          ic = 2
        }
        const a = this.#screen[ia],
          b = this.#screen[ib],
          c = this.#screen[ic]
        if (!a || !b || !c || a.z <= 0 || b.z <= 0 || c.z <= 0 || a.z >= 2 || b.z >= 2 || c.z >= 2) continue
        const back = (b.x - a.x) * (c.y - a.y) > (b.y - a.y) * (c.x - a.x)
        if (paint.wireframe) {
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.lineTo(c.x, c.y)
          ctx.closePath()
          continue
        }
        if ((back && paint.side === 0) || (!back && paint.side === 1)) continue
        const axis = this.#normal
          .subVectors(this.#local[ib], this.#local[ia])
          .cross(this.#edge.subVectors(this.#local[ic], this.#local[ia]))
          .normalize()
        if (back) axis.negate()
        const ambient = this.sky.intensity * (0.28 + 0.08 * axis.y)
        const direct = Math.max(0, this.#light.dot(axis)) * this.sun.intensity * 0.28
        this.#lit.copy(this.sun.color).multiplyScalar(direct).addScalar(ambient)
        if (paint.color) this.#lit.multiply(paint.color)
        if (paint.emissive) {
          const strength = paint.emissiveIntensity ?? 1
          this.#lit.r += paint.emissive.r * strength
          this.#lit.g += paint.emissive.g * strength
          this.#lit.b += paint.emissive.b * strength
        }
        surface.fill(a, b, c, this.#lit.getHex(), paint.opacity)
      }
      if (paint.wireframe) {
        ctx.strokeStyle = paint.color?.getStyle() ?? '#637795'
        ctx.lineWidth = Math.max(0.5, this.#ratio * 0.6)
        ctx.stroke()
      }
    }
  }

  render(scene: Scene, camera: Camera, exact = false) {
    const surface = this.#surface
    if (!surface) return
    const { width, height } = surface
    const ctx = this.#ctx
    scene.updateMatrixWorld(true)
    camera.updateMatrixWorld(true)
    this.#project.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.#light.subVectors(this.sun.position, this.sun.target.position).normalize()
    this.#budget = PREVIEW_FACES
    this.#exact = exact
    this.#wire = false
    surface.image.data.fill(0)
    surface.depth.fill(0)
    ctx.clearRect(0, 0, width, height)
    const solid: Mesh[] = [],
      glass: Mesh[] = []
    this.model.traverseVisible((item) => {
      if (item instanceof Mesh) (item.material.transparent ? glass : solid).push(item)
    })
    const distance = (mesh: Mesh) =>
      this.#edge.setFromMatrixPosition(mesh.matrixWorld).distanceToSquared(camera.position)
    glass.sort((a, b) => distance(b) - distance(a))
    for (const mesh of solid) this.#mesh(mesh, surface)
    for (const mesh of glass) this.#mesh(mesh, surface)
    // Wireframe draws directly to the canvas; a solid preview is composited over grid and sky.
    if (!this.#wire) ctx.putImageData(surface.image, 0, 0)
    ctx.globalCompositeOperation = 'destination-over'
    this.#lines(this.grid, 'rgba(100,122,154,.33)')
    if (this.floor.visible && (solid.length || glass.length)) {
      const center = this.#projectPoint(this.floor.position, new Vector3())
      const extent = this.#projectPoint(
        this.floor.position
          .clone()
          .addScaledVector(
            new Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
            this.floor.scale.x / 13,
          ),
        new Vector3(),
      )
      const radius = Math.abs(extent.x - center.x)
      if (center.z > 0 && radius > 0 && Number.isFinite(radius)) {
        ctx.save()
        ctx.translate(center.x, center.y)
        ctx.scale(1, Math.max(0.1, Math.abs(camera.matrixWorld.elements[6])))
        const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
        fill.addColorStop(0, 'rgba(28,43,74,.25)')
        fill.addColorStop(1, 'rgba(28,43,74,0)')
        ctx.fillStyle = fill
        ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius)
        ctx.restore()
      }
    }
    if (scene.background instanceof Color) {
      ctx.fillStyle = scene.background.getStyle()
      ctx.fillRect(0, 0, width, height)
    }
    ctx.globalCompositeOperation = 'source-over'
    this.#lines(this.selection, '#7950ec')
  }
  dispose() {
    this.#box.dispose()
    this.#surface = undefined
  }
}
