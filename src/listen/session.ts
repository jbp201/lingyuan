import { create } from 'zustand'
import { scope, safeError, toast } from '../core/app'
import { platform } from '../platform'
import { saveNewDesktopFile } from '../platform/desktop'
import type { Cue, Transcript } from './exports/model'
import type { Progress } from './speech/run'
import { readRecord, writeRecord, library, keepMedia, reopenMedia, type MediaRef } from './library'
import { recordOf, manualIssue } from './edit'
import { validate, durationCeiling } from './speech/decode'

type State = {
  record?: Transcript
  audio?: File
  unsavedAudio: boolean
  localAudio?: MediaRef
  fromArchive?: boolean
  owner: string
  progress?: Progress
  paused?: boolean
  completed: Cue[]
  savedCues?: number
  checkpointIssue?: string
  issue: string
  pending?: boolean
  modified?: boolean
  loading?: boolean
  saveError?: string
  back: Transcript[]
  ahead: Transcript[]
}
const clean = (): State => ({
  owner: scope(),
  record: undefined,
  audio: undefined,
  progress: undefined,
  unsavedAudio: false,
  completed: [],
  issue: '',
  back: [],
  ahead: [],
})
export const useSession = create<State>(() => clean())
const get = useSession.getState,
  put = useSession.setState
let controller: AbortController | undefined
let checkpoint: (() => Promise<void>) | undefined
let storing: Promise<unknown> | undefined
let hold: (() => void) | undefined
let serial = 0,
  timer: ReturnType<typeof setTimeout> | undefined
function resume() {
  hold?.()
  hold = undefined
}
export async function flush() {
  clearTimeout(timer)
  const { owner, record, modified } = get()
  if (!record || !modified) return
  put({ pending: true })
  try {
    await writeRecord(owner, record)
    if (get().record === record) put({ modified: false, saveError: undefined })
  } catch (e) {
    if (get().owner === owner && get().record === record) put({ saveError: safeError(e) })
    throw e
  } finally {
    if (get().owner === owner) put({ pending: false })
  }
}
function persist() {
  clearTimeout(timer)
  put({ modified: true })
  timer = setTimeout(() => void flush().catch(() => {}), 420)
}
function leave() {
  const save = checkpoint
  checkpoint = undefined
  if (save) void save().catch(() => toast('未能保存最近完成的转写，请在原资料空间检查已有片段。', 'alert'))
  serial++
  controller?.abort()
  controller = undefined
  resume()
  void flush().catch(() => toast('上个资料空间有文字稿未能保存，请检查本机可用空间。', 'alert'))
  put(clean(), true)
}
window.addEventListener('lingyuan:scope-leave', leave)
window.addEventListener('lingyuan:sign-out', leave)
window.addEventListener('lingyuan:flush', (e) => {
  const event = e as CustomEvent<{ waitUntil: (p: Promise<unknown>) => void }>
  if (get().modified) event.detail?.waitUntil(flush())
  if (checkpoint) event.detail?.waitUntil(checkpoint())
  if (storing) event.detail?.waitUntil(storing.catch(() => {}))
})
function checkpointInBackground() {
  if (checkpoint) void checkpoint().catch(() => {})
  if (get().modified) void flush().catch(() => {})
}
window.addEventListener('pagehide', checkpointInBackground)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) checkpointInBackground()
})

function fresh(owner: string, record?: Transcript, audio?: File, unsavedAudio = false) {
  serial++
  put({ ...clean(), owner, record, audio, unsavedAudio }, true)
}
const revisionTime = (previous: number) => Math.min(8640000000000000, Math.max(Date.now(), previous + 1))
export function change(next: Transcript) {
  const { record, progress, owner } = get()
  if (!record || record.id !== next.id || record === next || owner !== scope() || progress || get().loading)
    return
  put((s) => ({
    record: { ...next, updated: revisionTime(record.updated) },
    back: [...s.back.slice(-23), record],
    ahead: [],
    issue: '',
  }))
  persist()
}
export function undo(forward = false) {
  const { record, back, ahead, progress } = get()
  const from = forward ? ahead : back
  const next = from.at(-1)
  if (!record || !next || progress || get().loading) return
  const saved = { ...next, updated: revisionTime(record.updated) }
  put(
    forward
      ? { record: saved, back: [...back, record], ahead: ahead.slice(0, -1) }
      : { record: saved, back: back.slice(0, -1), ahead: [...ahead, record] },
  )
  persist()
}
export function clearRecording() {
  put({ audio: undefined, unsavedAudio: false, fromArchive: false })
}
export function leaveUnsaved(record: Transcript) {
  const state = get()
  if (
    !state.saveError ||
    !state.modified ||
    state.record !== record ||
    state.owner !== scope() ||
    state.pending ||
    state.loading ||
    state.progress ||
    storing
  )
    throw Error('保存状态已变化，请重新核对。')
  clearTimeout(timer)
  // A new recording must still be available to save after leaving the draft.
  fresh(state.owner, undefined, state.unsavedAudio ? state.audio : undefined, state.unsavedAudio)
}
export async function storeAudio(
  file: File | undefined,
  progress: (value: number) => void,
  signal: AbortSignal,
) {
  const { record, owner } = get()
  if (!record || scope() !== owner || storing) return
  const op = (async () => {
    await flush()
    if (get().record?.id !== record.id || scope() !== owner) throw Error('文字稿已切换。')
    const saved = await keepMedia(owner, record.id, file, progress, signal)
    if (get().record?.id !== record.id || scope() !== owner) return
    if (!saved && get().fromArchive) clearRecording()
    put({ localAudio: saved, fromArchive: !!saved, unsavedAudio: saved ? false : get().unsavedAudio })
  })()
  storing = op
  try {
    await op
  } finally {
    if (storing === op) storing = undefined
  }
}
export async function restoreMedia() {
  const { owner, record, localAudio } = get()
  if (!localAudio || !record) return
  const file = await reopenMedia(owner, localAudio)
  if (get().record?.id === record.id && get().owner === owner)
    put({ audio: file, fromArchive: true, unsavedAudio: false })
}
export async function keepAudio() {
  const { audio } = get()
  if (!audio) return
  const save = platform.kind === 'desktop' ? saveNewDesktopFile : platform.saveFile
  const bytes = new Uint8Array(await audio.arrayBuffer())
  await save(audio.name, audio.type || 'audio/wav', bytes)
  if (get().audio === audio) {
    put({ unsavedAudio: false })
    toast('录音已单独保存。')
  }
}
export function report(reason?: unknown) {
  put({ issue: reason ? safeError(reason) : '' })
}
export async function openSession(input?: Transcript | File | string, recorded = false) {
  const before = serial,
    owner = scope()
  if (get().progress || get().loading) throw Error('请先结束当前处理。')
  put({ loading: true, issue: '' })
  try {
    await flush()
    if (before !== serial || owner !== scope()) return
    if (input === undefined) return fresh(owner)
    if (typeof input === 'string') {
      const row = await readRecord(owner, input)
      const card = (await library(owner)).find((it) => it.id === input)
      if (card?.staging) await writeRecord(owner, row)
      let media: File | undefined,
        issue = ''
      if (card?.audio) {
        try {
          media = await reopenMedia(owner, card.audio)
        } catch {
          issue = '音频副本无法完整打开。文字稿仍可编辑，也可以重新关联原件。'
        }
      }
      if (before === serial && owner === scope()) {
        fresh(owner, row, media)
        put({ localAudio: card?.audio, fromArchive: !!media, issue })
      }
      return
    }
    if (input instanceof File) {
      if (/\.(?:srt|vtt|lytranscript\.json)$/i.test(input.name)) {
        const { importTranscript } = await import('./exports')
        const row = await importTranscript(input)
        if (before !== serial || owner !== scope()) return
        fresh(owner, row)
        persist()
      } else {
        validate(input)
        fresh(owner, undefined, input, recorded)
      }
      return
    }
    fresh(owner, input)
    persist()
  } finally {
    if (before === serial) put({ loading: false })
  }
}
export async function removeRecord(owner: string, key: string) {
  await flush()
  const row = await readRecord(owner, key)
  if (scope() !== owner) return
  await writeRecord(owner, row, true)
  if (get().record?.id === key) fresh(owner)
}
export function attachAudio(file: File) {
  validate(file)
  put({ audio: file, unsavedAudio: false, fromArchive: false, issue: '' })
}
export function stop() {
  controller?.abort()
  resume()
}
export function pause() {
  const state = get()
  if (!state.progress) return
  if (state.paused) resume()
  else if (checkpoint) void checkpoint().catch(() => {})
  put({ paused: !state.paused })
}
export function manual(duration: number) {
  const { audio, owner } = get()
  if (!audio || owner !== scope() || get().record || get().progress || get().loading) return
  const problem = manualIssue(duration)
  if (problem) return report(problem)
  const draft = recordOf(audio.name.replace(/\.[^.]+$/, ''), duration, [], audio.name)
  put({ record: draft })
  persist()
}
export async function start(seconds?: number) {
  const { audio, owner, progress } = get()
  if (!audio || progress || get().record || get().loading || owner !== scope()) return
  if (seconds && seconds > durationCeiling) return report('本机转写最长 4 小时，请先拆分音轨。')
  const sid = ++serial
  const own = () => sid === serial && scope() === owner && get().audio === audio
  const control = (controller = new AbortController())
  let total = Math.round((seconds || 0) * 1000)
  const completed: Cue[] = []
  const base = recordOf(audio.name.replace(/\.[^.]+$/, ''), 0, [], audio.name)
  const partialTitle = base.title.slice(0, 231).replace(/[\uD800-\uDBFF]$/, '') + ' · 部分'
  let stamp = base.updated
  let lastSave = 0,
    saved = 0
  let writing: Promise<void> | undefined
  const snapshot = (partial: boolean): Transcript => {
    stamp = revisionTime(stamp)
    return {
      ...base,
      updated: stamp,
      title: partial ? partialTitle : base.title,
      duration: Math.max(total, completed.at(-1)?.end || 0),
      cues: completed.slice(),
    }
  }
  // All progress saves and the final transcript use the same ID and the same
  // serialized writer. Only completed cues are included. Audio is never copied.
  const savePartial = (): Promise<void> => {
    const count = completed.length
    if (count <= saved) return writing || Promise.resolve()
    lastSave = Date.now()
    const draft = snapshot(true)
    saved = count
    const job = writeRecord(owner, draft)
      .then(() => {
        if (own() && get().progress) put({ savedCues: count, checkpointIssue: '' })
      })
      .catch((e) => {
        if (count === saved) saved = 0
        if (own() && get().progress) put({ checkpointIssue: safeError(e) })
        throw e
      })
    writing = job
    return job
  }
  checkpoint = savePartial
  let last = 0
  put({
    issue: '',
    checkpointIssue: '',
    savedCues: 0,
    paused: false,
    completed: [],
    progress: { label: '正在分析录音', percent: 0, total, elapsed: 0, cues: 0 },
  })
  let issue = ''
  try {
    const { recognize } = await import('./speech/run')
    if (!own()) return
    const result = await recognize(
      audio,
      seconds,
      control.signal,
      (info) => {
        if (!own()) return
        total = info.total
        if (info.elapsed && info.percent !== 100 && performance.now() - last < 105) return
        last = performance.now()
        put({ progress: info, completed: completed.slice(-3) })
      },
      (cues) => {
        if (!own()) return
        completed.push(...cues)
        if (!lastSave || Date.now() - lastSave >= 30000 || completed.length - saved >= 100)
          void savePartial().catch(() => {})
      },
      async () => {
        if (get().paused && !control.signal.aborted)
          await new Promise<void>((ok) => {
            hold = ok
          })
      },
    )
    total = result.duration
    if (!result.count) issue = '没有识别出普通话内容。可回听、手动记录或选择其他音频。'
  } catch (e) {
    issue = control.signal.aborted ? '已停止转写。' : safeError(e)
    if (completed.length) issue += ' 已保留 ' + completed.length + ' 个完成片段。'
  } finally {
    if (own()) {
      controller = undefined
      checkpoint = undefined
      resume()
      const draft = completed.length ? snapshot(!!issue) : undefined
      put({ progress: undefined, completed: [], record: draft, paused: false, issue })
      if (draft) persist()
    }
  }
}
