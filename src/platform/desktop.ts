import type { PlatformBridge, NativeRequest, NativeReply, NoticeTarget } from './contracts'
import type { NativeTopic, NativeCalls, NetworkStop } from './desktop-contract'
import type { WorkspaceAction, WorkspaceReply, WorkspaceOutput } from '../code/contracts'

export async function call<K extends NativeTopic>(
  topic: K,
  args: NativeCalls[K][0],
): Promise<NativeCalls[K][1]> {
  if (!window.lingyuan) throw new Error('此操作需要灵元桌面端')
  try {
    return await window.lingyuan.request(topic, args)
  } catch (e) {
    if (e instanceof Error)
      throw new Error(e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
    throw e
  }
}
function failure(stop: NetworkStop) {
  if (stop.stopped === 'cancelled') return new DOMException('请求已取消。', 'AbortError')
  return Error(
    stop.stopped === 'timeout' ? '等待服务响应超时，请检查网络后重试。' : '数据流已关闭，请重新请求。',
  )
}
async function transport(options: NativeRequest, signal: AbortSignal): Promise<NativeReply> {
  signal.throwIfAborted()
  const id = crypto.randomUUID()
  const abort = () => {
    void call('net.abort', id).catch(() => {})
  }
  const cleanup = () => signal.removeEventListener('abort', abort)
  signal.addEventListener('abort', abort, { once: true })
  try {
    const response = await call('net.open', { id, options })
    signal.throwIfAborted()
    if ('stopped' in response) throw failure(response)
    const { text, ...result } = response
    if (text !== undefined) {
      cleanup()
      return { ...result, body: text }
    }
    async function* read() {
      let ended = false
      try {
        while (!ended) {
          signal.throwIfAborted()
          const next = await call('net.read', id)
          signal.throwIfAborted()
          if ('stopped' in next) throw failure(next)
          ended = next.done
          if (next.text) yield next.text
        }
      } finally {
        cleanup()
        if (!ended) abort()
      }
    }
    return { ...result, body: read() }
  } catch (e) {
    cleanup()
    abort()
    throw e
  }
}
export async function saveNewDesktopFile(name: string, _mime: string, bytes: Uint8Array) {
  if (!(await call('file.save', { name, bytes, exclusive: true }))) throw new Error('已取消保存')
}
export const desktop: PlatformBridge = {
  kind: 'desktop',
  computer: typeof window === 'undefined' ? undefined : window.lingyuan?.computer,
  recognizeText: async (bytes) => (await import('./ocr')).recognizeText(bytes),
  recognizeLayout: async (bytes) => (await import('./ocr')).recognizeLayout(bytes),
  readSecret: (key) => call('secret.read', key),
  writeSecret: (key, value) => call('secret.write', { key, value }),
  transport,
  login: () => call('session.login', undefined),
  openUrl: (url) => call('external.open', url),
  async saveFile(name, _mime, bytes) {
    if (!(await call('file.save', { name, bytes }))) throw new Error('已取消保存')
  },
  deviceName: () => call('desktop.name', undefined),
  onShared: (listener) => {
    let active = true
    let tail = Promise.resolve()
    const drain = () => {
      tail = tail
        .then(async () => {
          if (!active) return
          const batch = await call('desktop.incoming', undefined)
          if (active && batch) listener(batch)
        })
        .catch(() => {
          if (active) listener({ issue: '无法读取系统传入的文件，请在工具箱中重新选择。' })
        })
    }
    const off = window.lingyuan!.listen('desktop.command', (data) => {
      if ((data as { op: string }).op === 'files') drain()
    })
    drain()
    return () => {
      active = false
      off()
    }
  },
  notify: (title, body, target) => call('desktop.notify', { title, body, target }),
  onNotice: (callback) =>
    window.lingyuan!.listen('desktop.command', (value) => {
      const msg = value as { op: string; target?: NoticeTarget }
      if (msg.op === 'notice' && msg.target) callback(msg.target)
    }),
  onResume: (callback) =>
    window.lingyuan!.listen('desktop.command', (value) => {
      if ((value as { op: string }).op === 'resume') callback()
    }),
  workspace: <A extends WorkspaceAction>(action: A) =>
    call('workspace', action) as Promise<WorkspaceReply<A>>,
  onWorkspaceOutput: (listener) =>
    window.lingyuan!.listen('workspace.event', (v) => listener(v as WorkspaceOutput)),
}
