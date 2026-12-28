import { useEffect, useRef, useState, type RefObject } from 'react'
import type { SceneEditor } from './editor'
import type { Stage } from './stage'
import { branchFlag, type Part, type Transform } from './scene'
import {
  animatedPose,
  keyAt,
  motionKey,
  moveKey,
  putKey,
  replaceTrack,
  trackFor,
  type Interpolation,
  type MotionClip,
  type MotionKey,
} from './motion'

type Cursor = { open: boolean; id?: string; frame: number; playing: boolean }
const resting: Cursor = { open: false, frame: 0, playing: false }
function bound(n: number, max: number) {
  return Math.min(max, Math.max(0, Math.round(n)))
}
function editable(part: Part, parts: Part[]) {
  return !branchFlag(part, parts, 'locked') && !branchFlag(part, parts, 'hidden')
}

export function useMotion(
  editor: SceneEditor,
  stage: RefObject<Stage | null>,
  warn: (text: string) => void,
) {
  const [cursor, set] = useState<Cursor>(resting)
  const [speed, rate] = useState(1)
  const [copied, store] = useState<{ key: MotionKey; name: string }>()
  const live = useRef(0)
  const { parts, animations: clips = [] } = editor.scene
  const current = clips.find((c) => c.id === cursor.id) ?? clips[0]
  const clip = cursor.open ? current : undefined
  const frame = clip && clip.id === cursor.id ? bound(cursor.frame, clip.frames) : 0
  const playing = !!(cursor.playing && clip && cursor.id === clip.id && clip.tracks.length)
  const active = editor.active
  const track = trackFor(clip, active?.id)
  const key = keyAt(track, frame)
  const canEdit = !!(clip && active && !playing && editable(active, parts))
  const pose = active && animatedPose(active, track, frame)

  function seek(time: number, running = false, action = clip) {
    const target = bound(time, action?.frames ?? 0)
    live.current = target
    set({ open: true, id: action?.id, frame: target, playing: running })
  }
  function pause() {
    if (playing) seek(live.current)
  }
  function toggle() {
    if (!clip?.tracks.length) return
    if (playing) pause()
    else seek(frame === clip.frames ? 0 : frame, true)
  }
  function choose(action?: MotionClip, time = 0, preserve = false) {
    const first =
      action?.tracks.find((track) => {
        const part = parts.find((p) => p.id === track.part)
        return part && !branchFlag(part, parts, 'hidden')
      })?.part ?? action?.tracks[0]?.part
    if (first && !(preserve && active) && !trackFor(action, active?.id)) editor.select(first)
    else if (!active) editor.select(parts.find((p) => editable(p, parts))?.id)
    live.current = bound(time, action?.frames ?? 0)
    set({ open: true, id: action?.id, frame: live.current, playing: false })
  }
  function open() {
    choose(current, current?.id === cursor.id ? cursor.frame : 0, true)
  }
  function close() {
    set({ ...cursor, open: false, frame: playing ? live.current : frame, playing: false })
  }
  function setSpeed(value: number) {
    if (playing) seek(live.current, true)
    rate(value)
  }
  useEffect(() => {
    // Undo or deletion can replace the current clip while a preview is active.
    if (!cursor.open) return
    if (cursor.id !== clip?.id || cursor.frame !== frame || cursor.playing !== playing) seek(frame)
  }, [cursor, clip?.id, frame, playing])

  function attempt(action: () => void) {
    try {
      action()
    } catch (reason) {
      warn(reason instanceof Error ? reason.message : '无法修改这个动作。')
    }
  }
  function jump(previous: boolean) {
    if (!clip) return
    const at = playing ? live.current : frame
    const keys = track?.keys ?? clip.tracks.flatMap((t) => t.keys)
    let closest = previous ? 0 : clip.frames
    for (const key of keys) {
      if (previous && key.frame < at) closest = Math.max(closest, key.frame)
      if (!previous && key.frame > at) closest = Math.min(closest, key.frame)
    }
    seek(closest)
  }
  function record(patch: Partial<Transform> = {}, source: 'field' | 'key' = 'field') {
    if (!canEdit || !clip || !active) return
    attempt(() => editor.recordPose(clip.id, active.id, frame, patch, source))
  }
  function moveObject(id: string, transform: Transform) {
    if (!cursor.open) {
      editor.transform(id, transform)
      return
    }
    if (!canEdit || !clip || active?.id !== id) return
    attempt(() => {
      try {
        editor.recordPose(clip.id, id, frame, transform, 'gizmo')
      } catch (error) {
        stage.current?.pose(clip, frame)
        throw error
      }
    })
  }
  function addKey() {
    if (!key) record({}, 'key')
  }
  function deleteKey(all = false) {
    if (!canEdit || !clip || !track) return
    if (!all && !key) return
    const keys = all ? [] : track.keys.filter((k) => k !== key)
    attempt(() => editor.putClip(replaceTrack(clip, { ...track, keys })))
  }
  function insert(key: MotionKey) {
    if (!canEdit || !clip || !active) return
    attempt(() => editor.putClip(putKey(clip, active.id, { ...key, frame })))
  }
  function retime(id: string, from: number, to: number) {
    if (!clip || playing) return
    const node = parts.find((p) => p.id === id)
    if (!node || !editable(node, parts)) return
    attempt(() => {
      const action = moveKey(clip, id, from, to)
      editor.putClip(action)
      seek(to)
    })
  }
  function ease(easing: Interpolation) {
    if (!canEdit || !clip || !track || easing === track.easing) return
    attempt(() => editor.putClip(replaceTrack(clip, { ...track, easing })))
  }
  function toggleLoop() {
    if (!clip) return
    pause()
    attempt(() => editor.putClip({ ...clip, loop: !clip.loop }))
  }
  return {
    visible: cursor.open,
    clips,
    clip,
    frame,
    playing,
    speed,
    live,
    canEdit,
    pose,
    track,
    key,
    copied,
    open,
    close,
    choose,
    seek,
    pause,
    toggle,
    setSpeed,
    jump,
    record,
    moveObject,
    addKey,
    deleteKey,
    retime,
    ease,
    toggleLoop,
    reset: () => insert(motionKey(frame)),
    copy: () => {
      if (key && active) store({ key, name: active.name })
    },
    paste: () => {
      if (copied) insert(copied.key)
    },
  }
}
export type MotionSession = ReturnType<typeof useMotion>
