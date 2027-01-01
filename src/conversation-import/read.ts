import type { Packet, ParseResult } from './model'

export function readArchive(files: File[], signal: AbortSignal, progress: (i: number) => void) {
  return new Promise<ParseResult>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' })
    const done = () => {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => {
      done()
      reject(new DOMException('已停止读取', 'AbortError'))
    }
    const fail = (message: string) => {
      done()
      reject(Error(message))
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = (event: MessageEvent<Packet>) => {
      if (signal.aborted) return
      const packet = event.data
      if (packet.status === 'reading') return progress(packet.current)
      if (packet.status === 'failed') return fail(packet.message)
      done()
      resolve(packet.value)
    }
    worker.onerror = () => fail('当前设备没有完成读取。请选较小的 JSON 分片再试。')
    worker.onmessageerror = () => fail('未能读取所选文件，请重新选择。')
    try {
      worker.postMessage(files)
    } catch {
      fail('当前系统无法打开该文件，请先将文件保存到本机。')
    }
  })
}
