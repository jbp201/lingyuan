// Browser entry for scripts/build-workshop.mjs. All four GLBs are self-contained.
import {
  AnimationMixer,
  Box3,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LinearFilter,
  LineBasicMaterial,
  LineSegments,
  LoadingManager,
  LoopOnce,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Spherical,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const poses = {
  cargo: [0.81, 0.64, 1.44],
  drone: [0.83, 0.83, 1.62],
  lamp: [0.69, 0.47, 1.57],
  port: [1.1, 0.76, 1.66],
}
const clamp = (v, low, high) => Math.max(low, Math.min(high, v))
const tau = Math.PI * 2
const up = new Vector3(0, 1, 0)

function release(root) {
  const resources = new Set()
  root.traverse((node) => {
    if (node.geometry) resources.add(node.geometry)
    if (node.material) {
      for (const mat of [].concat(node.material)) {
        if (mat.map) resources.add(mat.map)
        resources.add(mat)
      }
    }
  })
  for (const resource of resources) resource.dispose()
  root.removeFromParent()
}

// Four local softboxes create defined highlights without an environment image.
function studio(renderer, small) {
  const scene = new Scene()
  scene.background = new Color(0x959ead)
  const geometry = new PlaneGeometry()
  const boxes = [
    [[-4, 5, 2], [5, 4], 0xfff5e7, 4.7],
    [[3, 4, -4], [4, 6], 0xe4f3ff, 4.0],
    [[4, 0, 2], [1, 5], 0xf9fbff, 2.6],
    [[-4, 0, -3], [1.4, 5], 0xc7e5ff, 2.0],
  ]
  for (const [position, size, tint, intensity] of boxes) {
    const panel = new Mesh(
      geometry,
      new MeshBasicMaterial({
        color: new Color(tint).multiplyScalar(intensity),
        side: DoubleSide,
        toneMapped: false,
      }),
    )
    panel.position.fromArray(position)
    panel.scale.set(...size, 1)
    panel.lookAt(0, 0, 0)
    scene.add(panel)
  }
  const pmrem = new PMREMGenerator(renderer)
  try {
    return pmrem.fromScene(scene, 0.035, 0.1, 60, { size: small ? 64 : 128 })
  } finally {
    pmrem.dispose()
    release(scene)
  }
}

function contact() {
  const n = 96
  const pixels = new Uint8Array(n * n * 4)
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      const u = ((col + 0.5) / n) * 2 - 1
      const v = ((row + 0.5) / n) * 2 - 1
      const alpha = Math.max(0, 1 - u * u - v * v) ** 3
      pixels.set([255, 255, 255, Math.round(alpha * 255)], (row * n + col) * 4)
    }
  const texture = new DataTexture(pixels, n, n)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  const mesh = new Mesh(
    new PlaneGeometry(),
    new MeshBasicMaterial({
      map: texture,
      color: 0x17152d,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

// The faint calibration marks are real geometry in the ground plane.
function dial() {
  const lines = [],
    accents = []
  const point = (a, r) => [r * Math.cos(a), 0, r * Math.sin(a)]
  for (let i = 0; i < 180; i++) {
    const a = (i * tau) / 180
    lines.push(...point(a, 1), ...point(((i + 1) * tau) / 180, 1))
    if (i % 3 === 0) {
      const major = i % 15 === 0
      const list = i % 45 === 0 ? accents : lines
      list.push(...point(a, 1.018), ...point(a, major ? 1.073 : 1.04))
    }
    if (i % 45 < 4) accents.push(...point(a, 0.97), ...point(((i + 1) * tau) / 180, 0.97))
  }
  function layer(points) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
    return new LineSegments(
      geometry,
      new LineBasicMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    )
  }
  const group = new Group()
  group.add(layer(lines), layer(accents))
  return group
}

function materials(root) {
  const list = new Set()
  root.traverse((obj) => {
    if (!obj.isMesh) return
    const values = [].concat(obj.material)
    obj.castShadow = !values.every((m) => m.opacity < 0.45)
    obj.receiveShadow = true
    for (const material of values) {
      if (material.transparent) material.depthWrite = false
      list.add(material)
    }
  })
  return list
}

function actionFor(mixer, clip) {
  mixer.stopAllAction()
  const action = mixer.clipAction(clip)
  action.reset().setLoop(LoopOnce, 1).play()
  action.clampWhenFinished = true
  action.paused = true
  return action
}

function applyTime(mixer, action, time) {
  action.time = time
  mixer.update(0)
}

// Fit animated poses as well as the rest mesh, especially the open cargo lid.
// Unchanged meshes only contribute vertices once during the sweep.
function framing(root, mixer, clips, direction, subject = root) {
  const world = new Box3()
  const projected = new Box3()
  const basis = new Matrix4().lookAt(direction, new Vector3(), up)
  const toView = basis.clone().transpose()
  const vertex = new Vector3()
  const snapshots = new Map()
  const include = () => {
    root.updateMatrixWorld(true)
    subject.traverseVisible((mesh) => {
      if (!mesh.isMesh) return
      let previous = snapshots.get(mesh)
      if (previous?.equals(mesh.matrixWorld)) return
      if (!previous) snapshots.set(mesh, (previous = new Matrix4()))
      previous.copy(mesh.matrixWorld)
      const position = mesh.geometry.attributes.position
      for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
        world.expandByPoint(vertex)
        projected.expandByPoint(vertex.applyMatrix4(toView))
      }
    })
  }
  include()
  const base = world.clone()
  for (const clip of clips) {
    const action = actionFor(mixer, clip)
    for (let i = 0; i <= 12; i++) {
      applyTime(mixer, action, (clip.duration * i) / 12)
      include()
    }
  }
  mixer.stopAllAction()
  root.updateMatrixWorld(true)
  const view = projected.getSize(new Vector3())
  const look = projected.getCenter(new Vector3())
  look.y -= view.y * 0.035
  look.applyMatrix4(basis)
  return { base, world, view, look, direction }
}

export class WorkshopStage {
  constructor(canvas, gl, { dark, reduced, onTime, onScale, onFailure }) {
    this.canvas = canvas
    this.onTime = onTime
    this.onScale = onScale
    this.onFailure = onFailure
    this.camera = new PerspectiveCamera(27, 1, 0.03, 200)
    this.scene = new Scene()
    this.renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true })
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.small = matchMedia('(pointer:coarse)').matches || navigator.hardwareConcurrency <= 4
    this.room = studio(this.renderer, this.small)
    this.scene.environment = this.room.texture
    this.key = new DirectionalLight(0xfff0db, 3.05)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(1024, 1024)
    this.key.shadow.bias = -0.00022
    this.key.shadow.radius = 7
    this.fill = new HemisphereLight(0xf8fbff, 0xdbcfd1)
    this.rim = new DirectionalLight(0xc6e5ff)
    this.rim.position.set(4, 5, -5)
    this.floor = new Mesh(
      new PlaneGeometry(),
      new ShadowMaterial({
        transparent: true,
        depthWrite: false,
        color: 0x282344,
      }),
    )
    this.floor.rotation.x = -Math.PI / 2
    this.floor.receiveShadow = true
    this.contact = contact()
    this.dial = dial()
    this.scene.add(this.key, this.key.target, this.fill, this.rim, this.floor, this.contact, this.dial)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enablePan = false
    this.controls.enableDamping = !reduced
    this.controls.dampingFactor = 0.15
    this.controls.minPolarAngle = 0.055
    this.controls.maxPolarAngle = Math.PI - 0.055
    this.controls.rotateSpeed = 0.72
    this.controls.zoomSpeed = 0.9
    this.controls.addEventListener('change', this.invalidate)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.active = true
    this.speed = 1
    this.loop = true
    this.frame = 0
    this.running = false
    this.theme(dark)
  }
  async load(bytes, id, current) {
    const manager = new LoadingManager()
    manager.setURLModifier(() => {
      throw new Error('模型只允许使用内嵌资源。')
    })
    const result = await new GLTFLoader(manager).parseAsync(bytes, '')
    if (!current() || this.disposed) {
      release(result.scene)
      return
    }
    this.clear()
    const root = (this.root = result.scene)
    this.scene.add(root)
    this.materials = materials(root)
    this.mixer = new AnimationMixer(root)
    this.clips = result.animations
    if (!this.clips.length) throw new Error('找不到动画轨道。')
    this.direction = new Vector3(...poses[id]).normalize()
    this.bounds = framing(root, this.mixer, this.clips, this.direction)
    this.focuses = this.clips.map((clip) => {
      if (id !== 'port') return null
      const prop = root.getObjectByName(clip.name.split(' · ')[0])
      // View the chest from outside the jetty to keep the rope posts out of the close-up.
      const angle = prop?.name === '脉冲补给匣' ? new Vector3(-0.59, 0.9, 1.72).normalize() : this.direction
      return prop ? framing(root, this.mixer, [clip], angle, prop) : null
    })
    this.subject = this.bounds
    this.focused = false
    const { base, world } = this.bounds
    const extent = world.getSize(new Vector3())
    const size = base.getSize(new Vector3())
    const center = world.getCenter(new Vector3())
    const anchor = base.getCenter(new Vector3())
    const span = Math.max(extent.x, extent.y, extent.z)
    this.floor.position.set(anchor.x, base.min.y - 0.0015 * span, anchor.z)
    this.floor.scale.setScalar(span * 12)
    this.contact.scale.set(size.x * 1.66, size.z * 1.66, 1)
    this.contact.position.copy(this.floor.position)
    this.dial.position.copy(this.floor.position)
    this.hasDial = id !== 'port'
    const dialRadius = { cargo: 0.528, drone: 0.385, lamp: 0.483, port: 0 }[id]
    this.dial.scale.setScalar(Math.hypot(size.x, size.z) * dialRadius)
    this.key.position.copy(center).addScaledVector(new Vector3(-1.1, 5.0, 1.3), span)
    this.key.target.position.copy(center)
    this.key.shadow.normalBias = span * 0.0023
    Object.assign(this.key.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near: span,
      far: span * 8,
    })
    this.key.shadow.camera.updateProjectionMatrix()
    this.camera.near = span * 0.015
    this.camera.far = span * 80
    this.wireframe(false)
    this.resize(true)
    this.select(0)
    return this.clips.map((c, i) => ({
      name: c.name,
      duration: c.duration,
      loop: c.userData?.lingyuan?.loop ?? true,
      detail: !!this.focuses[i],
    }))
  }
  clear() {
    this.running = false
    if (this.root) {
      this.mixer.stopAllAction()
      this.mixer.uncacheRoot(this.root)
      release(this.root)
      this.root = null
      this.mixer = null
      this.action = null
      this.materials = null
      this.clips = null
      this.bounds = null
      this.subject = null
      this.focuses = null
    }
  }
  dispose() {
    this.disposed = true
    this.observer.disconnect()
    cancelAnimationFrame(this.frame)
    this.controls.dispose()
    this.clear()
    this.key.shadow.dispose()
    this.scene.environment = null
    this.room.dispose()
    release(this.scene)
    this.renderer.dispose()
  }
  theme(dark) {
    this.scene.environmentIntensity = dark ? 0.53 : 0.62
    this.renderer.toneMappingExposure = dark ? 0.92 : 1
    this.key.intensity = dark ? 2.95 : 3.2
    this.fill.intensity = dark ? 1.16 : 1.64
    this.rim.intensity = dark ? 2.4 : 1.33
    this.floor.material.opacity = dark ? 0.24 : 0.125
    this.contact.material.opacity = dark ? 0.5 : 0.29
    this.dial.children[0].material.color.set(dark ? 0xb3d5ff : 0x444d71)
    this.dial.children[0].material.opacity = dark ? 0.17 : 0.19
    this.dial.children[1].material.color.set(dark ? 0x82f9ec : 0x6151d2)
    this.dial.children[1].material.opacity = 0.67
    this.invalidate()
  }
  resize(initial = false) {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio || 1, 2.2, Math.sqrt((this.small ? 1450000 : 3000000) / (w * h))),
    )
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.bounds) {
      const factor = initial ? 1 : this.zoomLevel()
      const { x, y, z } = this.subject.view
      const vertical = clamp(1 - 76 / h, 0.58, 0.83)
      const width = clamp(1 - 54 / w, 0.74, 0.855)
      const margin = Math.max(y / vertical, x / (width * this.camera.aspect))
      this.distance = margin / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) + z * 0.29
      this.controls.minDistance = this.distance / 3.5
      this.controls.maxDistance = this.distance * 2.2
      if (initial) this.reset()
      else this.zoomTo(factor)
    }
    this.invalidate()
  }

  reset() {
    if (!this.bounds) return
    const damping = this.controls.enableDamping
    this.controls.enableDamping = false
    this.controls.update()
    this.controls.target.copy(this.subject.look)
    this.camera.position.copy(this.controls.target).addScaledVector(this.subject.direction, this.distance)
    this.controls.update()
    this.controls.enableDamping = damping
    this.invalidate()
  }
  zoomLevel() {
    return this.distance / Math.max(1e-7, this.controls.getDistance())
  }
  zoomTo(value) {
    if (!this.bounds) return
    const d = this.distance / clamp(value, 1 / 2.2, 3.5)
    this.camera.position.sub(this.controls.target).setLength(d).add(this.controls.target)
    this.controls.update()
    this.invalidate()
  }
  rotate(horizontal, vertical) {
    if (!this.bounds) return
    const v = this.camera.position.sub(this.controls.target)
    const polar = new Spherical().setFromVector3(v)
    polar.theta += horizontal
    polar.phi = clamp(polar.phi + vertical, this.controls.minPolarAngle, this.controls.maxPolarAngle)
    v.setFromSpherical(polar).add(this.controls.target)
    this.controls.update()
    this.invalidate()
  }
  wireframe(on) {
    for (const material of this.materials ?? []) material.wireframe = on
    this.renderer.shadowMap.enabled = !on
    this.floor.visible = !on
    this.renderer.shadowMap.needsUpdate = true
    this.invalidate()
  }
  select(index) {
    const clip = this.clips[index]
    this.index = index
    if (this.focused) this.focus(true)
    this.action = actionFor(this.mixer, clip)
    this.duration = clip.duration
    this.seek(0)
  }
  focus(on) {
    this.focused = !!(on && this.focuses[this.index])
    this.subject = this.focused ? this.focuses[this.index] : this.bounds
    this.camera.near = Math.max(...this.subject.view.toArray()) * 0.015
    this.resize(true)
  }
  seek(seconds) {
    if (!this.action) return
    this.time = clamp(seconds, 0, this.duration)
    applyTime(this.mixer, this.action, this.time)
    this.renderer.shadowMap.needsUpdate = true
    this.onTime(this.time, this.duration, this.running)
    this.invalidate()
  }
  play(on) {
    if (!this.action) return
    if (on && this.time >= this.duration - 0.00001) this.seek(0)
    this.running = on
    this.last = performance.now()
    this.onTime(this.time, this.duration, this.running)
    this.invalidate()
  }
  setActive(on) {
    this.active = on
    this.last = performance.now()
    if (on) this.invalidate()
    else {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    }
  }
  invalidate = () => {
    this.dirty = true
    this.schedule()
  }
  schedule() {
    if (this.frame || this.disposed || !this.active || !this.root) return
    this.frame = requestAnimationFrame(this.render)
  }
  render = (now) => {
    this.frame = 0
    if (!this.active || !this.root || this.disposed) return
    try {
      const delta = now - this.last
      if (this.running && !this.dirty && delta < (this.small ? 32 : 15)) {
        this.schedule()
        return
      }
      if (this.running) {
        this.last = now
        const next = this.time + Math.max(0, delta) * 0.001 * this.speed
        if (!this.loop && next >= this.duration) this.running = false
        this.time = this.loop ? next % this.duration : Math.min(this.duration, next)
        applyTime(this.mixer, this.action, this.time)
        this.onTime(this.time, this.duration, this.running)
        this.renderer.shadowMap.needsUpdate = true
      }
      this.dirty = false
      this.controls.update()
      const above = this.camera.position.y > this.floor.position.y
      this.dial.visible = above && this.hasDial
      this.contact.visible = above
      this.floor.visible = above && this.renderer.shadowMap.enabled
      const scale = Math.round(100 * this.zoomLevel())
      if (this.percent !== scale) {
        this.percent = scale
        this.onScale(scale)
      }
      this.renderer.render(this.scene, this.camera)
      if (this.running || this.dirty) this.schedule()
    } catch (error) {
      this.running = false
      this.onFailure(error)
    }
  }
}
