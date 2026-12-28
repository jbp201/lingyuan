import {
  AnimationClip,
  Euler,
  InterpolateDiscrete,
  InterpolateLinear,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
  type KeyframeTrack,
} from 'three'
import type { ModelGraph } from './geometry'
import { animatedPose, FPS, type MotionTrack } from './motion'
import type { SceneData } from './scene'

const radians = Math.PI / 180
const MAX_SAMPLES = 220_000

/** Preserve the authored direction over full turns. A single pair of quaternions
 * could otherwise make the receiving engine take the opposite, shorter arc. */
function sampleFrames(track: MotionTrack, duration: number, budget: number) {
  const result = [0]
  const add = (frame: number) => {
    if (result.length >= budget) throw new Error('动画采样量过大。请只导出一个动作或选择部分图层。')
    const previous = result[result.length - 1]
    if (Math.fround(frame / FPS) <= Math.fround(previous / FPS))
      throw new Error('相邻帧旋转过大，请延长这段动作的时间。')
    result.push(frame)
  }
  const { keys, easing } = track
  if (keys[0].frame > 0) add(keys[0].frame)
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i]
    const span = b.frame - a.frame
    const turns = b.rotation.map((n, j) => Math.abs(n - a.rotation[j]))
    const travel = turns[0] + turns[1] + turns[2]
    const fixed =
      !travel && a.offset.every((n, j) => n === b.offset[j]) && a.scale.every((n, j) => n === b.scale[j])
    let steps = 1
    if (!fixed && easing !== 'step') {
      if (easing === 'linear' && turns.filter(Boolean).length <= 1)
        steps = Math.max(1, Math.ceil(travel / 90))
      else steps = span * Math.max(1, Math.ceil(travel / (span * 60)))
    }
    for (let j = 1; j <= steps; j++) add(a.frame + (span * j) / steps)
  }
  if (result[result.length - 1] < duration) add(duration)
  return result
}

export function exportClips(scene: SceneData, graph: ModelGraph, selected?: string) {
  const parts = new Map(scene.parts.map((part) => [part.id, part]))
  const clips: AnimationClip[] = []
  let remaining = MAX_SAMPLES
  const euler = new Euler()
  const quaternion = new Quaternion()
  const previous = new Quaternion()
  for (const action of scene.animations ?? []) {
    if (selected && action.id !== selected) continue
    const channels: KeyframeTrack[] = []
    for (const track of action.tracks) {
      const node = parts.get(track.part)
      const object = graph.objects.get(track.part)
      if (!node || !object) continue
      const frames = sampleFrames(track, action.frames, remaining)
      remaining -= frames.length
      const times = Float32Array.from(frames, (f) => f / FPS)
      const positions = new Float32Array(frames.length * 3)
      const rotations = new Float32Array(frames.length * 4)
      const scales = new Float32Array(frames.length * 3)
      for (let i = 0; i < frames.length; i++) {
        const pose = animatedPose(node, track, frames[i])
        positions.set(pose.position, 3 * i)
        scales.set(pose.scale, 3 * i)
        const [x, y, z] = pose.rotation
        quaternion.setFromEuler(euler.set(x * radians, y * radians, z * radians, 'XYZ')).normalize()
        if (i && previous.dot(quaternion) < 0)
          quaternion.set(-quaternion.x, -quaternion.y, -quaternion.z, -quaternion.w)
        quaternion.toArray(rotations, 4 * i)
        previous.copy(quaternion)
      }
      // UUID binding avoids collisions between repeated layer names (including imported names with dots).
      const binding = object.uuid + '.'
      const mode = track.easing === 'step' ? InterpolateDiscrete : InterpolateLinear
      // Preserve channel endpoints and remove identical interior samples such
      // as the fixed position of a rotating hinge.
      channels.push(
        new VectorKeyframeTrack(binding + 'position', times, positions, mode).optimize(),
        new QuaternionKeyframeTrack(binding + 'quaternion', times, rotations, mode).optimize(),
        new VectorKeyframeTrack(binding + 'scale', times, scales, mode).optimize(),
      )
    }
    if (!channels.length) continue
    const clip = new AnimationClip(action.name, action.frames / FPS, channels)
    clip.userData = { lingyuan: { loop: action.loop, fps: FPS } }
    clips.push(clip)
  }
  if (!clips.length) throw new Error('导出范围内没有带关键帧的可见图层。')
  return clips
}
