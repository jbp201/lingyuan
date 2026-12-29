import { Box3, Vector3 } from 'three'
import { FPS, MAX_FRAMES, motionKey, newClip, type MotionClip, type MotionTrack } from '../motion'
import type { Lens, SceneData } from '../scene'
import type { Inventory, Unit } from './catalogue'
import { arrange, inspect, type Arrangement, type Travel } from './layout'

export const paces = { slow: '舒缓', normal: '常速', fast: '紧凑' } as const

/** Fit the sphere enclosing every translated vertex. Perspective uses the
 * tangent to the sphere, while orthographic projection fits its diameter. */
export function fitPose(box: Box3, lens: Lens): Lens {
  const center = box.getCenter(new Vector3())
  const angle = (lens.fov * Math.PI) / 360
  const distance =
    (0.55 * box.getSize(new Vector3()).length()) / (lens.orthographic ? Math.tan(angle) : Math.sin(angle))
  const axis = new Vector3(...lens.position).sub(new Vector3(...lens.target))
  if (!axis.lengthSq()) axis.set(1, 0.65, 1.45)
  const position = axis.setLength(Math.max(0.009, distance)).add(center)
  return { ...lens, position: position.toArray(), target: center.toArray() }
}

export type Plan = ReturnType<typeof plan>
export function plan(inventory: Inventory, settings: Arrangement) {
  const layout = arrange(inventory, settings)
  const { moving, all, steps } = layout
  const review = inspect(all, layout.span)
  const bounds = inventory.box.clone()
  const [desired, pause, hold] = {
    slow: [36, 10, 54],
    normal: [22, 6, 36],
    fast: [12, 3, 24],
  }[settings.pace]
  const available = Math.floor((MAX_FRAMES - hold) / 2 / Math.max(steps, 1))
  const duration = Math.min(desired, available)
  const stride = Math.min(desired + pause, available)
  const spread = steps ? (steps - 1) * stride + duration : 0
  const total = steps ? spread * 2 + hold : 0
  const tracks: MotionTrack[] = []
  const byUnit = new Map(all.map((row) => [row.unit.id, row]))
  let problem = ''
  const chapters: Travel[][] = []
  for (const row of moving) {
    const { unit, delta, step } = row
    bounds.union(row.endBox)
    const start = (row.start = (step - 1) * stride)
    const end = (row.end = start + duration)
    ;(chapters[step - 1] ??= []).push(row)
    // The studio's additive translation is expressed in the *parent* basis.
    // Transform the world displacement as a vector. Do not normalize it.
    for (const actor of unit.actors) {
      const offset = delta.clone().applyMatrix3(actor.intoParent).toArray()
      if (offset.some((n) => !Number.isFinite(n) || Math.abs(n) > 2e6)) {
        problem ||= '「' + actor.part.name + '」的局部位移过大，请缩短行程或检查上级缩放。'
        continue
      }
      const keys = [motionKey(0)]
      if (start) keys.push(motionKey(start))
      keys.push(
        motionKey(end, { offset }),
        motionKey(total - end, { offset: [...offset] }),
        motionKey(total - start),
      )
      if (start) keys.push(motionKey(total))
      tracks.push({ part: actor.part.id, easing: 'smooth', keys })
    }
  }
  let clip: MotionClip | undefined
  if (!problem && tracks.length) clip = newClip('拆解与复装', total, false, tracks)
  const lens = fitPose(problem ? inventory.box : bounds, inventory.scene.camera)
  if (![...lens.position, ...lens.target].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)) {
    problem ||= '展开范围超出项目相机坐标限制，请缩短行程或降低模型缩放。'
    clip = undefined
  }
  const markers = steps
    ? [0, ...chapters.map((c) => c[0].end), ...[...chapters].reverse().map((c) => total - c[0].start)]
    : [0]
  return {
    ...layout,
    inventory,
    bounds,
    lens,
    review,
    byUnit,
    chapters,
    markers,
    spread,
    total,
    clip,
    problem,
    shortened: steps > 0 && stride < desired + pause,
    duration,
  }
}

export function at(plan: Plan, frame: number) {
  const { spread, total, chapters } = plan
  if (!plan.clip || !frame) return { title: '合拢', rows: [] }
  if (frame >= total) return { title: '复装完成', rows: [] }
  if (frame >= spread && frame <= total - spread) return { title: '全部展开', rows: [] }
  const back = frame > spread
  const t = back ? total - frame : frame
  const index = back
    ? chapters.findIndex((c) => c[0].end >= t)
    : chapters.findLastIndex((c) => c[0].start <= t)
  const rows = chapters[index] ?? []
  return {
    title:
      (back ? '复装 ' : '拆解 ') + (back ? chapters.length - index : index + 1) + ' / ' + chapters.length,
    rows,
  }
}

export function fraction(row: Travel, total: number, frame: number) {
  if (!row.step) return 0
  const time = Math.min(frame, total - frame)
  if (time >= row.end) return 1
  if (time <= row.start) return 0
  const x = (time - row.start) / (row.end - row.start)
  return x * x * (3 - 2 * x)
}

export function stepText(row: Travel) {
  return row.fixed || '第 ' + row.step + ' 步'
}
export function formatTime(frame: number) {
  return (frame / FPS).toFixed(2) + ' s'
}
export function moveStep(plan: Plan, row: Travel, direction: number): string[] {
  const ids = plan.moving.map((r) => r.unit.id)
  const index = ids.indexOf(row.unit.id)
  if (index < 0) return ids
  ids.splice(index, 1)
  ids.splice(Math.max(0, Math.min(ids.length, index + direction)), 0, row.unit.id)
  return ids
}
export function editArrangement(settings: Arrangement, unit: Unit, patch: Travel['tuning']): Arrangement {
  const tuning = new Map(settings.tuning)
  tuning.set(unit.id, { ...tuning.get(unit.id), ...patch })
  return { ...settings, tuning }
}

/** Fit a paused pose without re-reading or recalculating geometry. */
export function poseBox(plan: Plan, frame: number) {
  const result = new Box3()
  for (const row of plan.all) {
    const delta = row.delta.clone().multiplyScalar(fraction(row, plan.total, frame))
    result.union(row.unit.box.clone().translate(delta))
  }
  return result
}

export function project(plan: Plan, camera: Lens = plan.lens, numbered = false): SceneData {
  const { inventory, clip } = plan
  if (!clip) throw new Error(plan.problem || '至少需要一个可移动的组件。')
  if (
    ![...camera.position, ...camera.target].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6) ||
    new Vector3(...camera.position).distanceTo(new Vector3(...camera.target)) < 0.001
  )
    throw new Error('当前视角超出项目的相机范围，请点击「适应全程」。')
  const { scene } = inventory
  const parts = numbered
    ? scene.parts.map((p) => {
        const group = inventory.byActor.get(p.id)?.code
        const item = inventory.byPiece.get(p.id)?.code
        const codes = [group, item].filter(Boolean).join(' ')
        return codes ? { ...p, name: (codes + ' · ' + p.name).slice(0, 100) } : p
      })
    : scene.parts
  return {
    ...scene,
    title: scene.title.slice(0, 90) + ' · 拆解演示',
    camera,
    parts,
    animations: [clip],
  }
}
