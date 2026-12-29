import {
  Box3,
  BoxHelper,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Mesh,
  Object3D,
  OrthographicCamera,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Camera,
  type WebGLRenderTarget,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import {
  ModelGraph,
  readTransform,
  relativeTransform,
  setTransform,
  triple,
  type Imports,
} from './geometry'
import { animatedPose, type MotionClip } from './motion'
import { fitCamera } from './io'
import { SoftwareViewport } from './software'
import {
  branchFlag,
  type Lens,
  type Part,
  type SceneData,
  type ToolMode,
  type Transform,
  type ViewSide,
  type Vec3,
} from './scene'
import { visibleBounds } from './bounds'

export interface StageOptions {
  selected?: string
  mode: ToolMode
  snap: boolean
  steps?: Vec3
  local: boolean
  spin: boolean
  wire: boolean
}
interface Listener {
  select: (id?: string) => void
  move: (id: string, transform: Transform) => void
  camera: (lens: Lens) => void
  stats: (stats: { objects: number; triangles: number }) => void
  rendered?: (camera: Camera) => void
}
const toRad = Math.PI / 180

function bounds(object: Object3D) {
  const output = new Box3()
  object.traverseVisible((child) => {
    if (child instanceof Mesh) {
      const geo = child.geometry
      if (!geo.boundingBox) geo.computeBoundingBox()
      if (geo.boundingBox) output.union(geo.boundingBox.clone().applyMatrix4(child.matrixWorld))
    }
  })
  return output
}

export class Stage {
  readonly #renderer: WebGLRenderer | SoftwareViewport
  readonly #scene = new Scene()
  readonly #model = new ModelGraph()
  readonly #perspective = new PerspectiveCamera()
  readonly #ortho = new OrthographicCamera()
  #camera: PerspectiveCamera | OrthographicCamera = this.#perspective
  readonly #orbit: OrbitControls
  readonly #gizmo: TransformControls
  readonly #selection = new BoxHelper(new Object3D(), 0x7254ee)
  readonly #sky = new HemisphereLight(0xf7fbff, 0xcad1eb)
  readonly #sun = new DirectionalLight()
  readonly #edge = new DirectionalLight(0xb2daff, 0.92)
  readonly #floor = new Mesh(
    new PlaneGeometry(1, 1),
    new ShadowMaterial({ color: 0x20334b, opacity: 0.2, transparent: true }),
  )
  readonly #grid = new GridHelper(12, 24, 0x70869c, 0x8899ae)
  readonly #ray = new Raycaster()
  readonly #observer: ResizeObserver
  readonly #visibility: IntersectionObserver
  readonly #events = new AbortController()
  readonly #room?: WebGLRenderTarget
  readonly #compact = matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 4
  #orbiting = false
  #sceneData?: SceneData
  #parts = new Map<string, Part>()
  #action?: MotionClip
  #poseFrame = 0
  #playing = false
  #view: StageOptions = { mode: 'orbit', snap: false, local: false, spin: false, wire: false }
  #selected?: Object3D
  #radius = 4
  #visible = true
  #disposed = false
  #frame = 0
  #last = 0
  #pointer?: { x: number; y: number; id: number }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly listener: Listener,
    forceSoftware = false,
  ) {
    const context = forceSoftware
      ? null
      : canvas.getContext('webgl2', {
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: false,
          powerPreference: this.#compact ? 'low-power' : 'high-performance',
        })
    if (context) {
      const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true })
      this.#renderer = renderer
      renderer.outputColorSpace = SRGBColorSpace
      renderer.toneMapping = NeutralToneMapping
      renderer.toneMappingExposure = 0.94
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = PCFShadowMap
      const pmrem = new PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      this.#room = pmrem.fromScene(room, 0.05, 0.1, 100, { size: this.#compact ? 128 : 256 })
      this.#scene.environment = this.#room.texture
      this.#scene.environmentIntensity = 0.35
      room.dispose()
      pmrem.dispose()
    } else {
      this.#renderer = new SoftwareViewport(
        canvas,
        this.#model.root,
        this.#grid,
        this.#selection,
        this.#sun,
        this.#sky,
        this.#floor,
      )
    }
    this.#orbit = new OrbitControls(this.#camera, canvas)
    this.#orbit.enableDamping = false
    this.#orbit.autoRotateSpeed = 1.15
    this.#orbit.zoomToCursor = true
    this.#orbit.addEventListener('change', this.draw)
    this.#orbit.addEventListener('start', () => {
      this.#orbiting = true
    })
    this.#orbit.addEventListener('end', () => {
      this.#orbiting = false
      this.#saveCamera()
    })
    this.#gizmo = new TransformControls(this.#camera, canvas)
    this.#gizmo.addEventListener('change', this.draw)
    this.#gizmo.addEventListener('dragging-changed', (event) => {
      this.#orbit.enabled = !event.value
      this.#pointer = undefined
    })
    const commitTransform = () => {
      const object = this.#gizmo.object
      if (!object) return
      const transform = readTransform(object)
      transform.scale = transform.scale.map((value) =>
        Math.max(0.001, Math.min(1000, value)),
      ) as Transform['scale']
      this.listener.move(object.userData.part, transform)
    }
    this.#gizmo.addEventListener('mouseUp', commitTransform)
    this.#sun.castShadow = true
    const shadow = this.#compact || canvas.clientWidth < 600 ? 1024 : 2048
    this.#sun.shadow.mapSize.set(shadow, shadow)
    this.#sun.shadow.bias = -0.0003
    this.#sun.shadow.radius = 2.4
    this.#edge.position.set(5, 3, -4)
    this.#floor.rotation.x = -Math.PI / 2
    this.#floor.receiveShadow = true
    this.#grid.material.transparent = true
    this.#grid.material.opacity = 0.34
    this.#grid.material.depthWrite = false
    this.#selection.material.depthTest = false
    this.#selection.material.transparent = true
    this.#selection.material.opacity = 0.85
    this.#selection.renderOrder = 3
    this.#selection.visible = false
    this.#scene.add(
      this.#model.root,
      this.#floor,
      this.#grid,
      this.#sky,
      this.#sun,
      this.#sun.target,
      this.#edge,
      this.#selection,
      this.#gizmo.getHelper(),
    )
    const { signal } = this.#events
    window.addEventListener(
      'lingyuan:flush',
      () => {
        if (this.#gizmo.dragging) commitTransform()
        else if (this.#orbiting) this.#saveCamera()
      },
      { signal, capture: true },
    )
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        this.#pointer =
          event.isPrimary && event.button === 0
            ? { x: event.clientX, y: event.clientY, id: event.pointerId }
            : undefined
      },
      { signal, capture: true },
    )
    canvas.addEventListener(
      'pointercancel',
      () => {
        this.#pointer = undefined
      },
      { signal },
    )
    canvas.addEventListener('pointerup', this.#pick, { signal })
    this.#observer = new ResizeObserver(() => this.#resize())
    this.#observer.observe(canvas)
    this.#visibility = new IntersectionObserver((rows) => {
      this.#visible = !!rows[0]?.isIntersecting
      this.draw()
    })
    this.#visibility.observe(canvas)
    document.addEventListener('visibilitychange', this.draw, { signal })
    this.#resize()
  }

  get software() {
    return this.#renderer instanceof SoftwareViewport
  }

  #hit(point: Vector2) {
    this.#ray.setFromCamera(point, this.#camera)
    const meshes: Mesh[] = []
    this.#model.root.traverseVisible((object) => {
      if (object instanceof Mesh) meshes.push(object)
    })
    return this.#ray.intersectObjects(meshes, false)[0]
  }

  dropPosition() {
    const hit = this.#hit(new Vector2())
    if (!hit) return triple(this.#orbit.target)
    const point = hit.point.clone().addScaledVector(this.#ray.ray.direction, -0.72)
    return triple(point)
  }

  #pick = (event: PointerEvent) => {
    const pointer = this.#pointer
    this.#pointer = undefined
    if (
      !pointer ||
      pointer.id !== event.pointerId ||
      this.#gizmo.dragging ||
      Math.hypot(pointer.x - event.clientX, pointer.y - event.clientY) > 5
    )
      return
    const box = this.canvas.getBoundingClientRect()
    const point = new Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    )
    const hit = this.#hit(point)?.object
    this.listener.select(hit?.userData.part)
  }

  get camera(): Lens {
    const offset = this.#camera.position.clone().sub(this.#orbit.target).divideScalar(this.#camera.zoom)
    return {
      position: triple(offset.add(this.#orbit.target)),
      target: triple(this.#orbit.target),
      fov: this.#sceneData?.camera.fov ?? 34,
      orthographic: this.#camera === this.#ortho,
    }
  }
  #saveCamera = () => this.listener.camera(this.camera)

  #project(width: number, height: number) {
    const aspect = width / height
    const angle = this.#sceneData?.camera.fov ?? 34
    const distance = this.#camera.position.distanceTo(this.#orbit.target)
    const scale = 1 / Math.min(1, aspect)
    const fov = 2 * Math.atan(Math.tan(angle * toRad * 0.5) * scale)
    // Scale the near plane with the orbit distance so small inlays do not flicker through
    // the shell when previewing a full object on a mobile depth buffer.
    this.#camera.near = Math.max(0.00001, Math.min(this.#radius * 0.02, distance * 0.008))
    this.#camera.far = Math.max(100, this.#radius * 500 + distance, distance * 2)
    if (this.#camera === this.#perspective) {
      this.#camera.aspect = aspect
      this.#camera.fov = fov / toRad
    } else {
      const half = distance * Math.tan(fov * 0.5)
      this.#ortho.top = half
      this.#ortho.bottom = -half
      this.#ortho.left = -half * aspect
      this.#ortho.right = half * aspect
    }
    this.#camera.updateProjectionMatrix()
  }

  #resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    const limit = this.software ? 680_000 : this.#compact ? 1_250_000 : 3_200_000
    this.#renderer.setPixelRatio(
      Math.min(devicePixelRatio || 1, this.#compact ? 1.5 : 2, Math.sqrt(limit / (w * h))),
    )
    this.#renderer.setSize(w, h, false)
    this.#project(w, h)
    this.#gizmo.setSize(w < 480 ? 1.1 : 0.8)
    this.draw()
  }

  setScene(scene: SceneData, imports: Imports, motionBounds?: Box3) {
    const old = this.#sceneData
    this.#sceneData = scene
    if (old?.parts !== scene.parts || old.title !== scene.title) {
      this.#model.sync(scene, imports)
      this.#parts = new Map(scene.parts.map((p) => [p.id, p]))
      this.listener.stats(this.#model.stats())
    }
    if (old?.parts !== scene.parts || old.lighting !== scene.lighting) this.#lighting(scene)
    if (motionBounds) {
      this.#orbit.minDistance = 0.005
      this.#orbit.maxDistance = Math.max(
        this.#radius * 70,
        motionBounds.getSize(new Vector3()).length() * 20,
      )
    }
    if (old?.camera !== scene.camera) this.#viewFrom(scene.camera)
    this.options(this.#view)
  }

  /** Motion only touches the preview graph. Playback must not rebuild geometry,
   * move the shadow floor with the subject, or add frames to the undo stack. */
  pose(clip?: MotionClip, frame = 0, playing = false) {
    if (this.#disposed || (!clip && !this.#action && !this.#playing)) return
    const wasPlaying = this.#playing
    if (this.#action && clip !== this.#action) {
      for (const track of this.#action.tracks) {
        const base = this.#parts.get(track.part)
        const object = this.#model.objects.get(track.part)
        if (base && object) setTransform(object, base)
      }
    }
    this.#action = clip
    this.#playing = playing
    this.#poseFrame = frame
    this.#applyPose(clip, frame)
    if (wasPlaying !== playing) this.options(this.#view)
    else this.draw()
  }

  #applyPose(clip: MotionClip | undefined, frame: number) {
    if (clip)
      for (const track of clip.tracks) {
        const base = this.#parts.get(track.part)
        const object = this.#model.objects.get(track.part)
        if (base && object) setTransform(object, animatedPose(base, track, frame))
      }
    this.#model.root.updateMatrixWorld(true)
  }

  previewPart(id: string, transform: Transform) {
    if (this.#disposed || !this.#action || this.#playing) return
    const object = this.#model.objects.get(id)
    if (!object) return
    setTransform(object, transform)
    object.updateMatrixWorld(true)
    this.draw()
  }

  #lighting(scene: SceneData) {
    const world = bounds(this.#model.root)
    const center = world.getCenter(new Vector3())
    const radius = (this.#radius = Math.max(
      0.2,
      world.isEmpty() ? 3 : world.getSize(new Vector3()).length() * 0.5,
    ))
    const y = world.isEmpty() ? 0 : world.min.y
    const light = scene.lighting
    this.#sky.intensity = light.ambient
    this.#sun.color.set(light.sun)
    this.#sun.intensity = light.power
    this.#sun.castShadow = light.shadows
    this.#floor.visible = light.shadows
    this.#floor.position.set(center.x, y - radius * 0.001, center.z)
    this.#floor.scale.setScalar(radius * 12)
    this.#grid.visible = light.grid
    this.#grid.position.set(center.x, y - radius * 0.0005, center.z)
    this.#grid.scale.setScalar(radius / 3)
    this.#sun.position
      .setFromSphericalCoords(radius * 4, (90 - light.elevation) * toRad, light.azimuth * toRad)
      .add(center)
    this.#sun.target.position.copy(center)
    this.#sun.shadow.normalBias = radius * 0.004
    const cam = this.#sun.shadow.camera
    const width = radius * 1.65
    Object.assign(cam, {
      left: -width,
      right: width,
      top: width,
      bottom: -width,
      near: radius * 0.02,
      far: radius * 10,
    })
    cam.updateProjectionMatrix()
    this.#orbit.minDistance = Math.max(0.005, radius * 0.04)
    // A saved animation camera can frame much more than the closed model.
    const distance = new Vector3(...scene.camera.position).distanceTo(new Vector3(...scene.camera.target))
    this.#orbit.maxDistance = Math.max(radius * 70, distance * 1.2)
  }

  #viewFrom(lens: Lens) {
    this.#camera = lens.orthographic ? this.#ortho : this.#perspective
    this.#camera.position.fromArray(lens.position)
    this.#camera.zoom = 1
    this.#orbit.target.fromArray(lens.target)
    this.#camera.lookAt(this.#orbit.target)
    this.#orbit.object = this.#camera
    this.#gizmo.camera = this.#camera
    this.#project(this.canvas.clientWidth || 1, this.canvas.clientHeight || 1)
    this.#orbit.update()
    this.draw()
  }
  focus(id?: string) {
    const object = id ? this.#model.objects.get(id) : this.#model.root
    if (!object) return
    const box = bounds(object)
    const clip = this.#action
    if (!id && clip?.tracks.length) {
      // Include key poses plus intermediate angles. Keep the cost bounded on phones.
      const times = new Set<number>()
      const steps = Math.min(40, clip.frames)
      for (let i = 0; i <= steps; i++) times.add((i * clip.frames) / steps)
      const keyed = [...new Set(clip.tracks.flatMap((track) => track.keys.map((k) => k.frame)))].sort(
        (a, b) => a - b,
      )
      const stride = Math.ceil(keyed.length / 60)
      for (let i = 0; i < keyed.length; i += stride) times.add(keyed[i])
      try {
        for (const frame of times) {
          this.#applyPose(clip, frame)
          box.union(bounds(object))
        }
      } finally {
        this.#applyPose(clip, this.#poseFrame)
      }
    }
    const lens = fitCamera(box, this.camera)
    const distance = new Vector3(...lens.position).distanceTo(new Vector3(...lens.target))
    this.#orbit.maxDistance = Math.max(this.#orbit.maxDistance, distance * 1.2)
    this.listener.camera(lens)
  }
  viewSide(side: ViewSide) {
    const current = this.camera
    const axis = { iso: [1, 0.65, 1.45], front: [0, 0, 1], top: [0, 1, 0.0001], right: [1, 0, 0] }[side]
    const center = this.#orbit.target
    const distance = this.#camera.position.distanceTo(center)
    const direction = new Vector3().fromArray(axis).setLength(distance)
    this.listener.camera({ ...current, position: triple(center.clone().add(direction)) })
  }
  relative(child: string, parent?: string) {
    const object = this.#model.objects.get(child)
    const target = parent ? this.#model.objects.get(parent) : this.#model.root
    if (!object || !target) throw new Error('找不到对象或分组。')
    return relativeTransform(object, target)
  }
  align(id: string, kind: 'center' | 'ground') {
    const object = this.#model.objects.get(id)
    if (!object?.parent) return
    const box = visibleBounds(object)
    if (box.isEmpty()) throw new Error('此对象没有可见几何体。')
    const world = object.getWorldPosition(new Vector3())
    if (kind === 'ground') world.y -= box.min.y
    else {
      const center = box.getCenter(new Vector3())
      world.x -= center.x
      world.z -= center.z
    }
    const position = triple(object.parent.worldToLocal(world))
    this.listener.move(id, { ...readTransform(object), position })
  }

  options(view: StageOptions) {
    this.#view = view
    const data = this.#sceneData
    const node = data?.parts.find((item) => item.id === view.selected)
    const visible = !!node && !!data && !branchFlag(node, data.parts, 'hidden')
    const target = visible && !this.#playing ? this.#model.objects.get(node.id) : undefined
    this.#selected = target
    this.#selection.visible = !!target && !bounds(target).isEmpty()
    if (target && this.#selection.visible) this.#selection.setFromObject(target)
    const gizmo = this.#gizmo
    if (
      this.software ||
      !target ||
      view.mode === 'orbit' ||
      !data ||
      !node ||
      branchFlag(node, data.parts, 'locked')
    ) {
      if (gizmo.object) gizmo.detach()
    } else {
      gizmo.setMode(view.mode)
      gizmo.setSpace(view.local ? 'local' : 'world')
      const [distance, angle, factor] = view.steps ?? [0.25, 15, 0.1]
      gizmo.setTranslationSnap(view.snap ? distance : null)
      gizmo.setRotationSnap(view.snap ? angle * toRad : null)
      gizmo.setScaleSnap(view.snap ? factor : null)
      if (gizmo.object !== target) gizmo.attach(target)
    }
    for (const object of this.#model.objects.values()) {
      if (!(object instanceof Mesh)) continue
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if ('wireframe' in material) material.wireframe = view.wire
      }
    }
    this.#orbit.autoRotate = view.spin
    this.draw()
  }

  draw = () => {
    if (this.#disposed || !this.#visible || document.hidden || this.#frame) return
    this.#frame = requestAnimationFrame((time) => {
      if (this.#disposed) return
      if (this.#view.spin && time - this.#last < (this.software ? 65 : this.#compact ? 31 : 0)) {
        this.#frame = 0
        this.draw()
        return
      }
      if (this.#view.spin && !this.#gizmo.dragging)
        this.#orbit.update(Math.min(0.15, (time - this.#last) / 1000))
      this.#last = time
      this.#frame = 0
      if (this.#selected) this.#selection.update()
      this.#renderer.render(this.#scene, this.#camera)
      this.listener.rendered?.(this.#camera)
      if (this.#view.spin) this.draw()
    })
  }

  capture(
    clear = false,
    cover = false,
    overlay?: (canvas: HTMLCanvasElement, camera: Camera) => void,
    size?: { width: number; height: number },
  ): HTMLCanvasElement {
    const output = document.createElement('canvas')
    const renderer = this.#renderer
    const { clientWidth, clientHeight } = this.canvas
    const ratio = Math.max(0.45, Math.min(2.8, clientWidth / Math.max(1, clientHeight)))
    output.width = size?.width ?? (cover ? 400 : Math.round(Math.min(2048, 2048 * ratio)))
    output.height = size?.height ?? (cover ? 270 : Math.round(output.width / ratio))
    const prior = [this.#selection, this.#grid, this.#gizmo.getHelper(), this.#floor].map(
      (item) => [item, item.visible] as const,
    )
    const density = renderer.getPixelRatio()
    try {
      for (const [item] of prior) item.visible = false
      this.#floor.visible = !clear && !!this.#sceneData?.lighting.shadows
      this.#scene.background = clear ? null : new Color(this.#sceneData?.lighting.background ?? '#dce5ee')
      renderer.setPixelRatio(1)
      renderer.setSize(output.width, output.height, false)
      this.#project(output.width, output.height)
      if (renderer instanceof SoftwareViewport) renderer.render(this.#scene, this.#camera, !cover)
      else renderer.render(this.#scene, this.#camera)
      output.getContext('2d')!.drawImage(renderer.domElement, 0, 0)
      overlay?.(output, this.#camera)
      return output
    } finally {
      this.#scene.background = null
      for (const [item, visible] of prior) item.visible = visible
      renderer.setPixelRatio(density)
      renderer.setSize(clientWidth || 1, clientHeight || 1, false)
      this.#project(clientWidth || 1, clientHeight || 1)
      this.draw()
    }
  }

  dispose() {
    this.#disposed = true
    this.#observer.disconnect()
    this.#visibility.disconnect()
    this.#events.abort()
    cancelAnimationFrame(this.#frame)
    this.#gizmo.detach()
    this.#gizmo.dispose()
    this.#orbit.dispose()
    this.#model.dispose()
    this.#parts.clear()
    this.#floor.geometry.dispose()
    this.#floor.material.dispose()
    this.#grid.dispose()
    this.#selection.dispose()
    this.#sun.shadow.dispose()
    this.#room?.dispose()
    this.#renderer.dispose()
  }
}
