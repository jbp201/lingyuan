import { Capacitor, registerPlugin } from '@capacitor/core'

type Ticket = { id: string }
type Result = { cancelled: true } | { size: number; dictation?: boolean }
type NativeRecorder = {
  beginRecording(options: Ticket & { theme?: string; dictation?: boolean }): Promise<Result>
  readRecording(options: Ticket & { offset: number }): Promise<{ base64: string }>
  releaseRecording(options: Ticket): Promise<void>
}
const recorder = registerPlugin<NativeRecorder>('LingyuanRecorder')
const header = 44
const sampleRate = 16_000
const maxBytes = header + 45 * 60 * sampleRate * 2
const block = 192 * 1024
const damaged = () => new Error('本次录音未能完整读取，请检查本机可用空间后重试。')

function checkHeader(bytes: Uint8Array, size: number) {
  if (bytes.length < header) throw damaged()
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (
    data.getUint32(0) !== 0x52494646 ||
    data.getUint32(4, true) !== size - 8 ||
    data.getUint32(8) !== 0x57415645 ||
    data.getUint32(12) !== 0x666d7420 ||
    data.getUint32(16, true) !== 16 ||
    data.getUint16(20, true) !== 1 ||
    data.getUint16(22, true) !== 1 ||
    data.getUint32(24, true) !== sampleRate ||
    data.getUint32(28, true) !== sampleRate * 2 ||
    data.getUint16(32, true) !== 2 ||
    data.getUint16(34, true) !== 16 ||
    data.getUint32(36) !== 0x64617461 ||
    data.getUint32(40, true) !== size - header
  )
    throw damaged()
}

function decode(text: string, expected: number) {
  if (typeof text !== 'string' || text.length !== Math.ceil(expected / 3) * 4) throw damaged()
  const raw = atob(text)
  if (raw.length !== expected) throw damaged()
  const bytes = new Uint8Array(expected)
  for (let i = 0; i < expected; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function filename(now: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
  return (
    '灵元录音-' + day + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '.wav'
  )
}

/** Only a recording explicitly accepted in the foreground activity is returned to the editor. */
export async function recordAndroid(
  signal?: AbortSignal,
  purpose: 'recording' | 'dictation' = 'recording',
): Promise<File | undefined> {
  if (signal?.aborted) return
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('LingyuanRecorder'))
    throw new Error('当前客户端不支持本机录音，请更新灵元或导入已有音频。')

  const ticket = { id: crypto.randomUUID() }
  let stopped = false
  let completed: File | undefined
  let wake: (() => void) | undefined
  let closing: Promise<void> | undefined
  const release = () =>
    (closing ??= Promise.resolve()
      .then(() => recorder.releaseRecording(ticket))
      .catch(() => {}))
  const cancel = () => {
    stopped = true
    wake?.()
    void release()
  }
  // Race only the current request. A single shared pending promise would retain callbacks
  // for every previous chunk of a long recording.
  async function receive<T>(run: () => Promise<T>) {
    if (stopped) return
    const cancelled = new Promise<undefined>((resolve) => {
      wake = () => resolve(undefined)
    })
    try {
      return await Promise.race([run(), cancelled])
    } finally {
      wake = undefined
    }
  }

  signal?.addEventListener('abort', cancel, { once: true })
  window.addEventListener('lingyuan:scope-leave', cancel)
  window.addEventListener('lingyuan:sign-out', cancel)
  window.addEventListener('pagehide', cancel)
  try {
    const theme = typeof document === 'undefined' ? undefined : document.documentElement.dataset.theme
    const dictation = purpose === 'dictation'
    const result = await receive(() => recorder.beginRecording({ ...ticket, theme, dictation }))
    if (stopped || (result && 'cancelled' in result && result.cancelled === true)) return
    if (!result || !('size' in result)) throw damaged()
    if (dictation !== (result.dictation === true)) throw damaged()
    const { size } = result
    if (dictation && size > header + 120 * sampleRate * 2) throw damaged()
    if (!Number.isSafeInteger(size) || size <= header || size > maxBytes || size % 2) throw damaged()

    const parts: Blob[] = []
    for (let offset = 0; offset < size; offset += block) {
      const next = await receive(() => recorder.readRecording({ ...ticket, offset }))
      if (stopped) return
      if (!next) throw damaged()
      const bytes = decode(next.base64, Math.min(block, size - offset))
      if (offset === 0) checkHeader(bytes, size)
      parts.push(new Blob([bytes]))
    }
    const now = new Date()
    const file = new File(parts, filename(now), { type: 'audio/wav', lastModified: now.getTime() })
    if (file.size !== size) throw damaged()
    completed = file
  } catch (error) {
    const issue = error as { code?: string; message?: string } | null
    if (stopped || issue?.code === 'CANCELLED') return
    if (issue?.code === 'RECORDER' && issue.message) throw new Error(issue.message)
    throw damaged()
  } finally {
    await release()
    signal?.removeEventListener('abort', cancel)
    window.removeEventListener('lingyuan:scope-leave', cancel)
    window.removeEventListener('lingyuan:sign-out', cancel)
    window.removeEventListener('pagehide', cancel)
  }
  return stopped || signal?.aborted ? undefined : completed
}
