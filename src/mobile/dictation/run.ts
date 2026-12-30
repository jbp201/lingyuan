import type { RefObject } from 'react'
import { scope, show, toast, ui, useStoreStatus, useUI, warn } from '../../core/app'
import { platform } from '../../platform'
import type { Cue } from '../../listen/exports/model'

export type VoiceMethod = 'offline' | 'system'
export type InputArea = RefObject<HTMLTextAreaElement | null>
export type Step = { label: string; percent: number }

const visible = () => !document.hidden && document.hasFocus()
const limit = 60_000
// A textarea normalizes CRLF. Preserve the original draft verbatim in the store.
const displayed = (text: string) => text.replace(/\r\n?/g, '\n')

// Android may resolve the activity callback slightly before the WebView regains focus.
function returned(signal: AbortSignal) {
  if (signal.aborted || visible()) return Promise.resolve(!signal.aborted)
  return new Promise<boolean>((resolve) => {
    const expires = Date.now() + 1600
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      resolve(!signal.aborted && visible() && Date.now() <= expires)
    }
    const check = () => {
      if (visible()) finish()
    }
    const timer = setTimeout(finish, 1600)
    signal.addEventListener('abort', finish, { once: true })
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
  })
}

async function transcribe(file: File, signal: AbortSignal, progress: (s: Step) => void) {
  progress({ label: '正在准备普通话识别', percent: 0 })
  const { recognize } = await import('../../listen/speech/run')
  signal.throwIfAborted()
  // No transcript editor, history, attachments or model requests. Only final phrases are kept.
  const lines: Cue[] = []
  await recognize(
    file,
    undefined,
    signal,
    ({ label, percent }) => {
      if (!signal.aborted) progress({ label, percent })
    },
    (add) => lines.push(...add),
    async () => signal.throwIfAborted(),
  )
  signal.throwIfAborted()
  if (!lines.length) throw Error('没听清普通话，请靠近麦克风再试。原草稿没有改动。')
  let value = '',
    end = 0
  for (const line of lines) {
    if (value) {
      if (line.start - end >= 1000) value += '\n'
      else if (/[A-Za-z0-9]$/.test(value) && /^[A-Za-z0-9]/.test(line.text)) value += ' '
    }
    value += line.text
    end = line.end
  }
  return value
}

export async function dictate(
  area: InputArea,
  method: VoiceMethod,
  controller: AbortController,
  progress: (s: Step) => void,
) {
  const { signal } = controller
  const field = area.current,
    initial = ui(),
    owner = scope()
  const current = () => {
    const s = ui()
    return (
      !!field?.isConnected &&
      field === area.current &&
      useStoreStatus.getState().ready &&
      owner === scope() &&
      initial.page === s.page &&
      initial.thread === s.thread &&
      initial.project === s.project &&
      initial.nextWorkspace === s.nextWorkspace &&
      // Even a new empty chat on the same route receives a fresh attachments array.
      initial.attachments === s.attachments &&
      initial.draft === s.draft &&
      !s.search &&
      !s.sidebar &&
      !s.activeDialog
    )
  }
  if (!field || !visible() || !current() || field.value !== displayed(initial.draft)) return
  if (initial.draft.length >= limit) {
    toast('草稿已满，请先缩短内容再使用语音输入。', 'alert')
    return
  }

  // Observe changes while the native activity owns focus, including an away-and-back switch.
  const cancel = () => controller.abort()
  const check = () => {
    if (!current()) cancel()
  }
  const unsubscribe = useUI.subscribe(check)
  const profile = useStoreStatus.subscribe(check)
  let native = false,
    left = false,
    resumed = false
  const blurred = () => {
    // The recorder covers the WebView once. Leaving again during a multi-block read is cancellation.
    if (!native || resumed) cancel()
    left = true
  }
  const focused = () => {
    if (left && visible()) resumed = true
  }
  const visibility = () => {
    if (document.hidden) blurred()
    else focused()
  }
  window.addEventListener('lingyuan:scope-leave', cancel)
  window.addEventListener('lingyuan:sign-out', cancel)
  window.addEventListener('pagehide', cancel)
  window.addEventListener('blur', blurred)
  window.addEventListener('focus', focused)
  document.addEventListener('visibilitychange', visibility)
  try {
    let words: string | undefined
    if (method === 'offline') {
      const { recordAndroid } = await import('../../listen/androidCapture')
      if (signal.aborted || !current() || !visible()) return
      native = true
      const file = await recordAndroid(signal, 'dictation')
      if (!file || !(await returned(signal))) return
      native = false
      if (!current() || signal.aborted || !visible()) return
      words = await transcribe(file, signal, progress)
    } else {
      native = true
      words = await platform.dictate?.()
      if (!words || !(await returned(signal))) return
      native = false
    }
    if (
      signal.aborted ||
      !current() ||
      !visible() ||
      !words.trim() ||
      field.value !== displayed(initial.draft)
    )
      return
    const gap = method === 'offline' && /\S$/.test(initial.draft) ? '\n' : ''
    const draft = initial.draft + gap + words
    if (draft.length > limit) throw Error('追加后超过 60,000 字符，原草稿未改动。请缩短内容后再试。')
    unsubscribe()
    // Treat speech as literal text, not a slash command or a submission.
    show({ draft })
    requestAnimationFrame(() => {
      if (
        area.current === field &&
        owner === scope() &&
        field.isConnected &&
        field.value === displayed(draft) &&
        field !== document.activeElement &&
        visible()
      ) {
        field.setSelectionRange(field.value.length, field.value.length)
        field.scrollTop = field.scrollHeight
      }
    })
    if (method === 'offline') toast('已追加到草稿，请核对人名、数字和时间。')
    return true
  } catch (e) {
    if ((e as { code?: string })?.code === 'CANCELLED') return
    if (native && !(await returned(signal))) return
    if (!signal.aborted && current() && visible()) {
      if ((e as { code?: string })?.code === 'VOICE_UNAVAILABLE') {
        toast('系统语音服务不可用。可从麦克风或“＋”选择离线口述。', 'alert')
      } else warn(e)
    }
  } finally {
    unsubscribe()
    profile()
    window.removeEventListener('lingyuan:scope-leave', cancel)
    window.removeEventListener('lingyuan:sign-out', cancel)
    window.removeEventListener('pagehide', cancel)
    window.removeEventListener('blur', blurred)
    window.removeEventListener('focus', focused)
    document.removeEventListener('visibilitychange', visibility)
  }
}
