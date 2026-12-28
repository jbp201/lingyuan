import {
  branchFlag,
  cloneBranch,
  dropBranch,
  MAX_PARTS,
  MAX_SOURCE,
  part,
  replacePart,
  type Kind,
  type Lens,
  type Part,
  type SceneData,
  type Transform,
  type Vec3,
} from './scene'
import { validateHierarchy } from './parse'
import { rememberScene, saveScene, type Project } from './library'
import type { Imports } from './geometry'
import { disposeImports } from './io'
import type { Placement } from './placement'
import {
  animatedPose,
  checkCapacity,
  keyFromPose,
  mergeClips,
  nearestRotation,
  pruneClips,
  putKey,
  trackFor,
  type MotionClip,
} from './motion'

interface Frame {
  scene: SceneData
  selected?: string
}
export interface EditorState extends Frame {
  canUndo: boolean
  canRedo: boolean
  status: 'new' | 'dirty' | 'saving' | 'saved' | 'failed'
  warning?: string
}

export class SceneEditor {
  readonly #scope: string
  readonly id: string
  readonly imports: Imports
  readonly #listeners = new Set<() => void>()
  readonly #undo: Frame[] = []
  readonly #redo: Frame[] = []
  #state: EditorState
  #revision: number
  #saved?: SceneData
  #last = { key: '', at: 0 }
  #timer?: ReturnType<typeof setTimeout>
  #saving?: Promise<void>

  constructor(scope: string, project: Project, imports: Imports) {
    this.id = project.id
    this.#scope = scope
    this.imports = imports
    this.#revision = project.revision
    this.#saved = project.revision ? project.scene : undefined
    this.#state = {
      scene: project.scene,
      canUndo: false,
      canRedo: false,
      status: project.revision ? 'saved' : 'new',
    }
  }
  getState = () => this.#state
  get scene() {
    return this.#state.scene
  }
  get active() {
    return this.scene.parts.find((item) => item.id === this.#state.selected)
  }
  subscribe = (fn: () => void) => {
    this.#listeners.add(fn)
    return () => {
      this.#listeners.delete(fn)
    }
  }
  #show(change: Partial<EditorState>) {
    this.#state = {
      ...this.#state,
      ...change,
      canUndo: this.#undo.length > 0,
      canRedo: this.#redo.length > 0,
    }
    for (const fn of this.#listeners) fn()
  }
  #frame(): Frame {
    return { scene: this.scene, selected: this.#state.selected }
  }
  #present(next: Frame) {
    this.#show({ ...next, status: this.#saved === next.scene ? 'saved' : 'dirty', warning: undefined })
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.save().catch(() => undefined), 740)
  }
  #edit(scene: SceneData, key = '', selected: string | null | undefined = this.#state.selected) {
    if (scene === this.scene) return
    const now = Date.now()
    if (!key || this.#last.key !== key || now - this.#last.at > 640) {
      this.#undo.push(this.#frame())
      if (this.#undo.length > 70) this.#undo.shift()
    }
    this.#last = { key, at: now }
    this.#redo.length = 0
    this.#present({ scene, selected: selected ?? undefined })
    if (this.imports.size > scene.assets.length) {
      const alive = new Set(
        [...this.#undo, this.#state].flatMap((frame) => frame.scene.assets.map((asset) => asset.id)),
      )
      for (const [id, items] of this.imports)
        if (!alive.has(id)) {
          this.imports.delete(id)
          disposeImports(new Map([[id, items]]))
        }
    }
  }
  undo() {
    const previous = this.#undo.pop()
    if (!previous) return
    this.#redo.push(this.#frame())
    this.#last.key = ''
    this.#present(previous)
  }
  redo() {
    const next = this.#redo.pop()
    if (!next) return
    this.#undo.push(this.#frame())
    this.#last.key = ''
    this.#present(next)
  }
  select = (id?: string) => {
    if (this.#state.selected !== id) this.#show({ selected: id })
  }
  rename(value: string) {
    const title = value.trim().slice(0, 100)
    if (title && title !== this.scene.title) this.#edit({ ...this.scene, title })
  }
  camera = (camera: Lens) => {
    if (JSON.stringify(camera) !== JSON.stringify(this.scene.camera)) {
      this.#present({ ...this.#frame(), scene: { ...this.scene, camera } })
    }
  }
  light(change: Partial<SceneData['lighting']>) {
    this.#edit(
      { ...this.scene, lighting: { ...this.scene.lighting, ...change } },
      'light.' + Object.keys(change).join(),
    )
  }
  patch(id: string, change: Partial<Part>, combine = true) {
    const next = replacePart(this.scene, id, change)
    if ('parent' in change) validateHierarchy(next.parts)
    this.#edit(next, combine ? id + '.' + Object.keys(change).join() : '')
  }
  transform = (id: string, change: Transform) => this.patch(id, change, false)
  putClip(clip: MotionClip, combine = '') {
    const all = this.scene.animations ?? []
    const name = clip.name.trim()
    if (
      !name ||
      name.length > 60 ||
      /[\p{Cc}]/u.test(name) ||
      all.some((c) => c.id !== clip.id && c.name === name)
    )
      throw new Error('请使用不重复的动作名称，最多 60 个字符。')
    const previous = all.find((c) => c.id === clip.id)
    if (previous === clip) return
    const available = new Set(this.scene.parts.map((p) => p.id))
    if (clip.tracks.some((t) => !available.delete(t.part)))
      throw new Error('动作中的图层已移除或重复，请重新选择。')
    const next = name === clip.name ? clip : { ...clip, name }
    const animations = previous ? all.map((c) => (c === previous ? next : c)) : [...all, next]
    checkCapacity(animations)
    this.#edit({ ...this.scene, animations }, combine)
  }
  removeClip(id: string) {
    const animations = this.scene.animations?.filter((c) => c.id !== id)
    if (!animations || animations.length === this.scene.animations?.length) return
    this.#edit({ ...this.scene, animations: animations.length ? animations : undefined })
  }
  recordPose(
    clipId: string,
    id: string,
    frame: number,
    patch: Partial<Transform>,
    source: 'field' | 'gizmo' | 'key' = 'key',
  ) {
    const node = this.scene.parts.find((p) => p.id === id)
    const clip = this.scene.animations?.find((c) => c.id === clipId)
    if (!node || !clip) throw new Error('请先选择动作和目标图层。')
    if (branchFlag(node, this.scene.parts, 'locked') || branchFlag(node, this.scene.parts, 'hidden'))
      throw new Error('请先显示并解锁此图层及所属组。')
    const current = animatedPose(node, trackFor(clip, id), frame)
    const pose = { ...current, ...patch }
    if (source === 'gizmo') pose.rotation = nearestRotation(current.rotation, pose.rotation)
    const key = keyFromPose(node, pose, frame)
    this.putClip(
      putKey(clip, id, key),
      source === 'field' ? ['motion', clipId, id, frame, ...Object.keys(patch)].join('.') : '',
    )
  }
  add(kind: Exclude<Kind, 'mesh'>, drop?: Vec3) {
    if (this.scene.parts.length >= MAX_PARTS) throw new Error('已达到场景对象上限。')
    const parent =
      this.active?.kind === 'group' &&
      !branchFlag(this.active, this.scene.parts, 'locked') &&
      !branchFlag(this.active, this.scene.parts, 'hidden')
        ? this.active.id
        : undefined
    const count = this.scene.parts.filter((obj) => obj.kind === kind).length
    const node = part(kind, { parent })
    if (count) node.name += ' ' + (count + 1)
    if (!parent && kind !== 'group' && this.scene.parts.length) {
      node.position = drop ?? [0, Math.max(0.5, this.scene.camera.target[1] + 1.4), 0]
    }
    const parts = [...this.scene.parts, node]
    validateHierarchy(parts)
    this.#edit({ ...this.scene, parts }, '', node.id)
  }
  insert(source: SceneData, imports: Imports, drop?: Vec3) {
    if (!source.parts.length) throw new Error('所选文件中没有可插入的部件。')
    const group = part('group', { name: source.title })
    const ids = new Map(source.parts.map((node) => [node.id, crypto.randomUUID()]))
    const assets = new Map(source.assets.map((asset) => [asset.id, crypto.randomUUID()]))
    const parts = [
      ...this.scene.parts,
      group,
      ...source.parts.map((node) => ({
        ...node,
        id: ids.get(node.id)!,
        parent: node.parent ? ids.get(node.parent) : group.id,
        asset: node.asset ? assets.get(node.asset) : undefined,
      })),
    ]
    validateHierarchy(parts)
    // A single parent transform fits the imported composition to the viewport. Child
    // dimensions, material slots and transforms remain editable in their original units.
    const span = (lens: Lens) =>
      Math.hypot(...lens.position.map((n, i) => n - lens.target[i])) * Math.tan((lens.fov * Math.PI) / 360)
    if (this.scene.parts.length) {
      const ratio = Math.min(1000, Math.max(0.001, (0.32 * span(this.scene.camera)) / span(source.camera)))
      group.scale = [ratio, ratio, ratio]
      group.position = (drop ?? this.scene.camera.target).map(
        (n, i) => n - source.camera.target[i] * ratio,
      ) as Vec3
    }
    const next = {
      ...this.scene,
      parts,
      animations: mergeClips(this.scene.animations, source.animations, ids),
      camera: this.scene.parts.length ? this.scene.camera : source.camera,
      assets: [
        ...this.scene.assets,
        ...source.assets.map((asset) => ({ ...asset, id: assets.get(asset.id)! })),
      ],
    }
    if (next.assets.length > 24 || JSON.stringify(next).length > MAX_SOURCE)
      throw new Error('合并后项目超过容量，请单独打开此文件。')
    for (const [id, items] of imports) this.imports.set(assets.get(id)!, items)
    this.#edit(next, '', group.id)
  }
  duplicate() {
    const node = this.active
    if (!node) return
    const copy = cloneBranch(this.scene, node.id)
    this.#edit(copy.scene, '', copy.id)
  }
  group() {
    const item = this.active
    if (!item) return
    const folder = part('group', {
      name: (item.name + ' 组').slice(0, 100),
      position: [...item.position],
      parent: item.parent,
    })
    const next = replacePart(this.scene, item.id, { parent: folder.id, position: [0, 0, 0] })
    const parts = [...next.parts, folder]
    validateHierarchy(parts)
    this.#edit({ ...next, parts }, '', folder.id)
  }
  ungroup(relative: (id: string, parent?: string) => Transform) {
    const item = this.active
    if (item?.kind !== 'group') return
    let selected: string | undefined
    const parts = this.scene.parts
      .filter((node) => node.id !== item.id)
      .map((node) => {
        if (node.parent !== item.id) return node
        selected ??= node.id
        return { ...node, ...relative(node.id, item.parent), parent: item.parent }
      })
    const animations = pruneClips(this.scene.animations, new Set(parts.map((p) => p.id)))
    this.#edit({ ...this.scene, parts, animations }, '', selected ?? null)
  }
  arrange(result: Placement) {
    validateHierarchy(result.parts)
    this.#edit(
      { ...this.scene, parts: result.parts, animations: result.animations ?? this.scene.animations },
      '',
      result.selected,
    )
  }
  remove() {
    const node = this.active
    if (!node) return
    const next = dropBranch(this.scene, node.id)
    this.#edit(next, '', node.parent ?? null)
  }
  async save(cover?: string): Promise<void> {
    clearTimeout(this.#timer)
    if (this.#saving) {
      await this.#saving
      return this.save(cover)
    }
    const scene = this.scene
    if (!cover && this.#saved === scene) return
    this.#show({ status: 'saving' })
    const pending = saveScene(this.#scope, { id: this.id, revision: this.#revision, scene }, cover)
      .then(async (card) => {
        this.#revision = card.updated
        this.#saved = scene
        await rememberScene(this.#scope, this.id)
        this.#show({ status: this.scene === scene ? 'saved' : 'dirty', warning: undefined })
      })
      .catch((reason) => {
        this.#show({
          status: 'failed',
          warning: reason instanceof Error ? reason.message : '保存失败，请导出本机项目。',
        })
        throw reason
      })
      .finally(() => {
        this.#saving = undefined
      })
    this.#saving = pending
    await pending
  }
  flush(): Promise<void> {
    return this.#state.status === 'new' ? Promise.resolve() : this.save()
  }
  dispose() {
    clearTimeout(this.#timer)
    this.#listeners.clear()
    disposeImports(this.imports)
  }
}
