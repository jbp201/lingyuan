import {
  BoxHelper,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Object3D,
  OrthographicCamera,
  Scene,
  Vector3,
} from 'three'
import { ModelGraph, type Imports } from './geometry'
import { visibleBounds } from './bounds'
import { SoftwareViewport } from './software'
import type { SceneData, ViewSide } from './scene'
import type { Detail } from './detail'

const axes: Record<ViewSide, Vector3> = {
  front: new Vector3(0, 0, 1),
  right: new Vector3(1, 0, 0),
  top: new Vector3(0, 1, 0),
  iso: new Vector3(1, 0.73, 1.56).normalize(),
}

export class ProductDrawing {
  readonly graph = new ModelGraph()
  readonly world = new Scene()
  readonly box
  readonly size
  readonly #floor = new Object3D()
  readonly #sun = new DirectionalLight()
  readonly #sky = new HemisphereLight()
  readonly #grid = new GridHelper(2, 2)
  readonly #selection = new BoxHelper(new Object3D())
  constructor(data: SceneData, imports: Imports, level: Detail = 0) {
    this.graph.sync(data, imports, level)
    this.world.add(this.graph.root)
    this.box = visibleBounds(this.graph.root)
    this.size = this.box.getSize(new Vector3())
    this.#grid.visible = this.#selection.visible = false
    const center = this.box.getCenter(new Vector3())
    if (![center.x, center.y, center.z, this.size.length()].every(Number.isFinite)) {
      this.dispose()
      throw new Error('场景坐标不完整，无法绘制。')
    }
    this.#sun.color.set(data.lighting.sun)
    this.#sun.position.set(-0.72, 1.48, 1.08)
    this.#sun.intensity = 2.65
    this.#sky.intensity = 1.76
    this.#floor.position.set(center.x, this.box.min.y, center.z)
    this.#floor.scale.setScalar(Math.max(this.size.x, this.size.z) * 8)
  }
  span(side: ViewSide, aspect: number) {
    const { x, y, z } = this.size
    if (side === 'front') return Math.max(x / aspect, y)
    if (side === 'right') return Math.max(z / aspect, y)
    if (side === 'top') return Math.max(x / aspect, z)
    const axis = axes.iso
    const horizontal = new Vector3().crossVectors(new Vector3(0, 1, 0), axis).normalize()
    const vertical = new Vector3().crossVectors(axis, horizontal)
    const diagonal = (v: Vector3) => Math.abs(x * v.x) + Math.abs(y * v.y) + Math.abs(z * v.z)
    return Math.max(diagonal(horizontal) / aspect, diagonal(vertical))
  }
  render(
    canvas: HTMLCanvasElement,
    side: ViewSide,
    options: { exact?: boolean; span?: number; shadow?: boolean } = {},
  ) {
    if (this.box.isEmpty()) throw new Error('请先选择一个可见模型。')
    const { width, height } = canvas
    const aspect = width / height
    const span = Math.max(1e-8, options.span ?? this.span(side, aspect)) * 0.57
    const depth = Math.max(0.0001, this.size.length())
    const camera = new OrthographicCamera(
      -span * aspect,
      span * aspect,
      span,
      -span,
      0.01 * depth,
      6 * depth,
    )
    const center = this.box.getCenter(new Vector3())
    camera.position.copy(center).addScaledVector(axes[side], 2 * depth)
    if (side === 'top') camera.up.set(0, 0, -1)
    camera.lookAt(center)
    this.#floor.visible = side === 'iso' && !!options.shadow
    const renderer = new SoftwareViewport(
      canvas,
      this.graph.root,
      this.#grid,
      this.#selection,
      this.#sun,
      this.#sky,
      this.#floor,
    )
    try {
      renderer.setSize(width, height)
      renderer.render(this.world, camera, options.exact !== false)
    } finally {
      renderer.dispose()
    }
    return canvas
  }
  dispose() {
    this.#grid.dispose()
    this.#selection.dispose()
    this.graph.dispose()
  }
}

export function canvasBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('图片编码失败。'))), 'image/png')
  }).then(async (b) => new Uint8Array(await b.arrayBuffer()))
}
