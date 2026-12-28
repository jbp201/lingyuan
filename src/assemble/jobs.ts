import type { Progress, ReadResult, ReadTask, Step, WriteTask } from './engine'

type Reply = { progress: Progress } | { error: string } | { value: Uint8Array | ReadResult }

export function run(task: ReadTask, signal: AbortSignal, step: Step): Promise<ReadResult>
export function run(task: WriteTask, signal: AbortSignal, step: Step): Promise<Uint8Array>
export function run(task: ReadTask | WriteTask, signal: AbortSignal, step: Step) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./assembly.worker.ts', import.meta.url), { type: 'module' })
  let timer: number | undefined
  let cancel: () => void
  return new Promise<Uint8Array | ReadResult>((resolve, reject) => {
    const deadline = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(
        () => reject(new Error('处理时间过长，已停止。请检查原件或分批组卷。')),
        120_000,
      )
    }
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('progress' in data) {
        step(data.progress)
        deadline()
      } else if ('error' in data) reject(new Error(data.error))
      else resolve(data.value)
    }
    worker.onerror = worker.onmessageerror = () =>
      reject(new Error('本机 PDF 处理失败，请减少文件数或重新打开。'))
    deadline()
    worker.postMessage(task)
  }).finally(() => {
    signal.removeEventListener('abort', cancel)
    window.clearTimeout(timer)
    worker.terminate()
  })
}
