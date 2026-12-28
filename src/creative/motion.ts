import type { Part, Transform, Vec3 } from './scene'

export const FPS = 30
export const MAX_FRAMES = 60 * FPS
export const MAX_CLIPS = 16
export const MAX_KEYS = 6000
export const interpolation = { smooth: '缓入缓出', linear: '线性', step: '阶跃' } as const
export type Interpolation = keyof typeof interpolation

/** Deltas are in the part's parent coordinates. Keep the base pose independently editable. */
export interface MotionKey {
  frame: number
  offset: Vec3
  rotation: Vec3
  scale: Vec3
}
export interface MotionTrack {
  part: string
  easing: Interpolation
  keys: MotionKey[]
}
export interface MotionClip {
  id: string
  name: string
  frames: number
  loop: boolean
  tracks: MotionTrack[]
}
export type ClipOptions = Pick<MotionClip, 'name' | 'frames' | 'loop'>

export const keyCount = (clip: MotionClip) => clip.tracks.reduce((sum, t) => sum + t.keys.length, 0)
export const secondText = (frames: number) => Number((frames / FPS).toFixed(3)) + ' 秒'
export function motionKey(frame: number, values: Partial<Omit<MotionKey, 'frame'>> = {}): MotionKey {
  return { frame, offset: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], ...values }
}
export function newClip(name: string, frames = 90, loop = true, tracks: MotionTrack[] = []): MotionClip {
  checkFrame(frames, MAX_FRAMES, 1)
  return { id: crypto.randomUUID(), name, frames, loop, tracks }
}
export const motionStarts = {
  blank: ['空白动作', '动作'],
  spin: ['绕 Y 轴自转 360°', '自转'],
  float: ['沿 Y 轴上浮 0.25 再回落', '浮动'],
  hinge: ['绕 X 轴打开 75° 再合上', '开合'],
  pulse: ['放大至 1.15 倍再复原', '缩放'],
} as const
export type MotionStart = keyof typeof motionStarts
export function startClip(options: ClipOptions, preset: MotionStart, node?: Part) {
  const { name, frames, loop } = options
  if (preset === 'blank') return newClip(name, frames, loop)
  if (!node) throw new Error('请先选择可见且未锁定的图层。')
  if (frames < 2) throw new Error('预设动作的结束帧至少为 2，便于保留中间姿态。')
  const middle = Math.round(frames / 2)
  const keys = [motionKey(0)]
  if (preset === 'float') keys.push(motionKey(middle, { offset: [0, 0.25, 0] }))
  if (preset === 'hinge') keys.push(motionKey(middle, { rotation: [-75, 0, 0] }))
  if (preset === 'pulse') keys.push(motionKey(middle, { scale: [1.15, 1.15, 1.15] }))
  keys.push(preset === 'spin' ? motionKey(frames, { rotation: [0, 360, 0] }) : motionKey(frames))
  return newClip(name, frames, loop, [
    { part: node.id, easing: preset === 'spin' ? 'linear' : 'smooth', keys },
  ])
}
export function nextClipName(clips: MotionClip[], prefix = '动作') {
  let index = 1
  const base = prefix.trim().slice(0, 50) || '动作'
  while (clips.some((c) => c.name === base + ' ' + index)) index++
  return base + ' ' + index
}
export function trackFor(clip?: MotionClip, part?: string) {
  return clip?.tracks.find((t) => t.part === part)
}
export const keyAt = (track: MotionTrack | undefined, frame: number) =>
  track?.keys.find((key) => key.frame === frame)

function zip(a: Vec3, b: Vec3, op: (x: number, y: number) => number): Vec3 {
  return [op(a[0], b[0]), op(a[1], b[1]), op(a[2], b[2])]
}
const plus = (a: number, b: number) => a + b
const minus = (a: number, b: number) => a - b
const multiply = (a: number, b: number) => a * b
const divide = (a: number, b: number) => a / b

/** A track holds its first/last authored pose outside its keyed interval.
 * Interpolate unwrapped Euler angles here, so e.g. 720° deliberately means two turns. */
export function sampleKey(track: MotionTrack, frame: number): MotionKey {
  const { keys, easing } = track
  if (frame <= keys[0].frame) return keys[0]
  let low = 0,
    high = keys.length - 1
  if (frame >= keys[high].frame) return keys[high]
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (keys[mid].frame <= frame) low = mid
    else high = mid
  }
  const a = keys[low],
    b = keys[high]
  if (easing === 'step' || a.frame === frame) return a
  const t = (frame - a.frame) / (b.frame - a.frame)
  const u = easing === 'smooth' ? t * t * (3 - 2 * t) : t
  const lerp = (x: number, y: number) => x + (y - x) * u
  return {
    frame,
    offset: zip(a.offset, b.offset, lerp),
    rotation: zip(a.rotation, b.rotation, lerp),
    scale: zip(a.scale, b.scale, lerp),
  }
}
export function animatedPose(node: Transform, track: MotionTrack | undefined, frame: number): Transform {
  if (!track) return node
  const delta = sampleKey(track, frame)
  return {
    position: zip(node.position, delta.offset, plus),
    rotation: zip(node.rotation, delta.rotation, plus),
    scale: zip(node.scale, delta.scale, multiply),
  }
}
export function keyFromPose(base: Transform, pose: Transform, frame: number): MotionKey {
  return {
    frame,
    offset: zip(pose.position, base.position, minus),
    rotation: zip(pose.rotation, base.rotation, minus),
    scale: zip(pose.scale, base.scale, divide),
  }
}
export function nearestRotation(previous: Vec3, next: Vec3): Vec3 {
  // A gizmo returns canonical XYZ angles. Choose the equivalent branch closest to the last pose.
  const near = (a: number, b: number) => b + 360 * Math.round((a - b) / 360)
  const canonical = zip(previous, next, near)
  const flip = zip(previous, [next[0] + 180, 180 - next[1], next[2] + 180], near)
  const distance = (v: Vec3) => Math.hypot(...zip(v, previous, minus))
  return distance(canonical) <= distance(flip) ? canonical : flip
}

export function replaceTrack(clip: MotionClip, next: MotionTrack): MotionClip {
  const found = trackFor(clip, next.part)
  const tracks = !next.keys.length
    ? clip.tracks.filter((t) => t !== found)
    : found
      ? clip.tracks.map((t) => (t === found ? next : t))
      : [...clip.tracks, next]
  return { ...clip, tracks }
}

export function putKey(clip: MotionClip, id: string, next: MotionKey): MotionClip {
  checkFrame(next.frame, clip.frames)
  checkKey(next)
  const existing = trackFor(clip, id)
  const track: MotionTrack = existing ?? {
    part: id,
    easing: 'smooth',
    keys: next.frame ? [motionKey(0)] : [],
  }
  const keys = [...track.keys.filter((k) => k.frame !== next.frame), next].sort((a, b) => a.frame - b.frame)
  return replaceTrack(clip, { ...track, keys })
}

export function moveKey(clip: MotionClip, id: string, from: number, to: number): MotionClip {
  checkFrame(to, clip.frames)
  const track = trackFor(clip, id)
  const key = keyAt(track, from)
  if (!track || !key) throw new Error('找不到要移动的关键帧。')
  if (from === to) return clip
  if (keyAt(track, to)) throw new Error('目标帧已有关键帧，请选一个空位。')
  const keys = track.keys
    .map((k) => (k === key ? { ...k, frame: to } : k))
    .sort((a, b) => a.frame - b.frame)
  return replaceTrack(clip, { ...track, keys })
}

export function resizeClip(clip: MotionClip, options: ClipOptions, stretch: boolean): MotionClip {
  checkFrame(options.frames, MAX_FRAMES, 1)
  const tracks =
    options.frames === clip.frames
      ? clip.tracks
      : clip.tracks.map((track) => {
          if (!stretch) {
            if (track.keys[track.keys.length - 1].frame > options.frames)
              throw new Error('时长短于已有关键帧。请延长动作或勾选按比例调整。')
            return track
          }
          const keys = track.keys.map((k) => ({
            ...k,
            frame: Math.round((k.frame * options.frames) / clip.frames),
          }))
          if (keys.some((k, i) => i > 0 && k.frame === keys[i - 1].frame))
            throw new Error('缩短后会有关键帧重合。请延长动作或先调整密集的关键帧。')
          return { ...track, keys }
        })
  return { ...clip, ...options, tracks }
}

export function pruneClips(clips: MotionClip[] | undefined, keep: Set<string>, removeEmpty = false) {
  if (!clips?.length) return clips
  return clips.flatMap((clip) => {
    const tracks = clip.tracks.filter((t) => keep.has(t.part))
    if (removeEmpty && !tracks.length) return []
    return [tracks.length === clip.tracks.length ? clip : { ...clip, tracks }]
  })
}

function remapTracks(tracks: MotionTrack[], ids: Map<string, string>) {
  return tracks.flatMap((track) => {
    const part = ids.get(track.part)
    return part ? [{ ...track, part }] : []
  })
}
export function copyTracks(clips: MotionClip[] | undefined, copies: Map<string, string>[]) {
  if (!clips?.length || !copies.length) return clips
  const next = clips.map((clip) => {
    const extra = copies.flatMap((ids) => remapTracks(clip.tracks, ids))
    return extra.length ? { ...clip, tracks: [...clip.tracks, ...extra] } : clip
  })
  checkCapacity(next)
  return next
}
export function mergeClips(
  clips: MotionClip[] | undefined,
  incoming: MotionClip[] | undefined,
  ids: Map<string, string>,
) {
  if (!incoming?.length) return clips
  const result = [...(clips ?? [])]
  for (const clip of incoming) {
    const name = result.some((c) => c.name === clip.name) ? nextClipName(result, clip.name) : clip.name
    result.push(newClip(name, clip.frames, clip.loop, remapTracks(clip.tracks, ids)))
  }
  checkCapacity(result)
  return result
}
export function checkCapacity(clips: MotionClip[]) {
  if (clips.length > MAX_CLIPS) throw new Error('每个项目最多保留 ' + MAX_CLIPS + ' 个动作。')
  if (clips.reduce((n, c) => n + keyCount(c), 0) > MAX_KEYS)
    throw new Error('项目超过 ' + MAX_KEYS.toLocaleString('zh-CN') + ' 个关键帧，请精简动作。')
}

function checkFrame(value: number, max: number, min = 0) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error('帧号需要是 ' + min + ' 到 ' + max + ' 之间的整数。')
}
function vector(value: unknown, low: number, high: number): asserts value is Vec3 {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high)
  )
    throw new Error('关键帧坐标、角度或缩放无效。缩放必须为正数。')
}
function checkKey(key: MotionKey) {
  vector(key.offset, -2e6, 2e6)
  vector(key.rotation, -2e6, 2e6)
  vector(key.scale, 1e-8, 1e8)
}
function object(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('无效的动作、轨道或关键帧。')
  return input as Record<string, unknown>
}

export function readClips(input: unknown, parts: Part[]): MotionClip[] | undefined {
  if (input == null) return
  if (!Array.isArray(input) || input.length > MAX_CLIPS) throw new Error('场景动作列表无效或超出容量。')
  const targets = new Set(parts.map((p) => p.id))
  const ids = new Set<string>()
  const names = new Set<string>()
  let total = 0
  return input.map((value) => {
    const row = object(value)
    const id = row.id ?? crypto.randomUUID()
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (typeof id !== 'string' || !id.trim() || id.length > 100 || ids.has(id) || /[\p{Cc}]/u.test(id))
      throw new Error('动作标识符无效或重复。')
    if (!name || name.length > 60 || names.has(name) || /[\p{Cc}]/u.test(name))
      throw new Error('请为每个动作使用不重复的名称，最多 60 个字符。')
    ids.add(id)
    names.add(name)
    if (typeof row.frames !== 'number') throw new Error('请指定动作总帧数。')
    const frames = row.frames
    checkFrame(frames, MAX_FRAMES, 1)
    if (row.loop != null && typeof row.loop !== 'boolean') throw new Error('循环选项应为布尔值。')
    const seen = new Set<string>()
    if (!Array.isArray(row.tracks) || row.tracks.length > parts.length)
      throw new Error('动作轨道数量无效。')
    const tracks: MotionTrack[] = row.tracks.map((entry) => {
      const t = object(entry)
      if (typeof t.part !== 'string' || !targets.has(t.part) || seen.has(t.part))
        throw new Error('动画轨道引用的部件不存在或重复。')
      seen.add(t.part)
      const easing = t.easing ?? 'smooth'
      if (typeof easing !== 'string' || !Object.hasOwn(interpolation, easing))
        throw new Error('未知的关键帧插值方式。')
      if (!Array.isArray(t.keys) || !t.keys.length || (total += t.keys.length) > MAX_KEYS)
        throw new Error('轨道需要关键帧，每个项目最多 ' + MAX_KEYS + ' 个关键帧。')
      let last = -1
      const keys = t.keys.map((entry) => {
        const k = object(entry)
        if (typeof k.frame !== 'number' || k.frame <= last)
          throw new Error('关键帧需要按时间递增且不能重复。')
        checkFrame(k.frame, frames)
        last = k.frame
        const key = motionKey(k.frame)
        if (k.offset != null) {
          vector(k.offset, -2e6, 2e6)
          key.offset = [...k.offset]
        }
        if (k.rotation != null) {
          vector(k.rotation, -2e6, 2e6)
          key.rotation = [...k.rotation]
        }
        if (k.scale != null) {
          vector(k.scale, 1e-8, 1e8)
          key.scale = [...k.scale]
        }
        return key
      })
      return { part: t.part, easing: easing as Interpolation, keys }
    })
    return { id, name, frames, loop: row.loop ?? true, tracks }
  })
}
