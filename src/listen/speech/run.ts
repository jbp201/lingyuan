import type { Cue } from '../exports/model'
import { transcriptLimits } from '../exports/model'
import { openAudio } from './decode'
import { rate, type SpeechRequest, type SpeechResponse } from './codec'
import { joined, toCues } from './segment'

export type Progress = {
  label: string
  percent: number
  total: number
  elapsed: number
  cues: number
  excerpt?: string
}

function session(signal: AbortSignal, report: (label: string, p: number) => void) {
  const worker = new Worker(new URL('./speech.worker.ts', import.meta.url), {
    type: 'module',
    name: '灵元 · 本机转写',
  })
  let failed: Error | undefined
  let pending: { accept: (data: SpeechResponse) => void; reject: (e: unknown) => void } | undefined
  const fail = (e: Error) => {
    failed = e
    pending?.reject(e)
    pending = undefined
  }
  const stop = () => {
    worker.terminate()
    fail(new DOMException('已停止转写', 'AbortError'))
  }
  signal.addEventListener('abort', stop, { once: true })
  worker.onmessage = (event: MessageEvent<SpeechResponse>) => {
    const data = event.data
    if (data.event === 'progress') return report(data.label, data.step)
    if (data.event === 'error') return fail(new Error(data.issue))
    const current = pending
    pending = undefined
    current?.accept(data)
  }
  worker.onerror = (e) => {
    e.preventDefault()
    fail(Error('无法启动本机识别线程，请重新打开录音整理，或尝试更短的文件。'))
  }
  worker.onmessageerror = () => fail(Error('无法读取转写结果，请保留原音频。'))
  return {
    send(next: SpeechRequest) {
      signal.throwIfAborted()
      return new Promise<SpeechResponse>((accept, reject) => {
        if (failed) return reject(failed)
        pending = { accept, reject }
        worker.postMessage(next, next.action === 'read' ? [next.samples.buffer] : [])
      })
    },
    close() {
      signal.removeEventListener('abort', stop)
      worker.terminate()
    },
  }
}

/** A single buffer at a time bounds the message queue. A user stop keeps only
 * completed phrases; partial tokens never turn into saved transcript text. */
export async function recognize(
  file: File,
  seconds: number | undefined,
  signal: AbortSignal,
  progress: (info: Progress) => void,
  onLines: (add: Cue[]) => void,
  beforeChunk: () => Promise<void>,
) {
  let total = Math.round((seconds || 0) * 1000),
    elapsed = 0,
    position = 0,
    count = 0,
    letters = 0
  const update = (label: string, percent: number, excerpt = '') =>
    progress({ label, percent, total, elapsed, cues: count, excerpt })
  update('正在读取音轨', 0)
  const stream = await openAudio(file, signal, seconds)
  total = Math.round(stream.seconds * 1000)
  let channel: ReturnType<typeof session> | undefined
  const chunks = (reply: SpeechResponse) => {
    if (reply.event !== 'chunk') throw Error('本机语音识别未返回有效片段。')
    elapsed = Math.round((reply.sent * 1000) / rate)
    total = Math.max(elapsed, total)
    const fresh: Cue[] = []
    for (const result of reply.results) {
      const rows = toCues(result, position, elapsed)
      for (const item of rows) {
        if (count >= transcriptLimits.cues || letters + item.text.length > transcriptLimits.characters)
          throw Error('文字稿已达容量上限。请保留现有部分并拆分音频继续。')
        position = item.end
        fresh.push(item)
        letters += item.text.length
        count++
      }
    }
    if (fresh.length) onLines(fresh)
    update(
      '正在本机转写',
      Math.min(99, 5 + Math.round((94 * elapsed) / Math.max(1, total))),
      joined(reply.partial),
    )
  }
  try {
    signal.throwIfAborted()
    channel = session(signal, (label, p) => update(label, Math.round(p / 20)))
    await channel.send({ action: 'init' })
    for await (const data of stream.audio) {
      await beforeChunk()
      signal.throwIfAborted()
      chunks(await channel.send({ action: 'read', samples: data }))
    }
    chunks(await channel.send({ action: 'end' }))
    if (!elapsed) throw Error('没有读取到音频。请尝试标准 WAV 或 MP3。')
    update(count ? '已完成初稿' : '没有听清普通话语音', 100)
    return { duration: total, count }
  } finally {
    channel?.close()
    stream.close()
  }
}
