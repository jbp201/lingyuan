import { peerKey, type Peer, type Permissions } from './wire'

export type LinkResult = { seconds: number; access: Permissions }

export function permissionsFor(peer: Peer, enabled: boolean): Permissions {
  const share = enabled && peer.permission.share
  return {
    share,
    review: share && peer.permission.review,
    recent: share && !!peer.permission.recent,
    autoStart: share && peer.permission.autoStart,
  }
}

// Checks never go into the durable outbox. Only the answering pairing can
// satisfy a live request, even if a task is also visible on another channel.
const pending = new Map<
  string,
  {
    key: string
    complete: (access?: Permissions, error?: unknown) => void
  }
>()

export function measureLink(peer: Peer, ref: string, send: () => Promise<void>, signal: AbortSignal) {
  return new Promise<LinkResult>((resolve, reject) => {
    signal.throwIfAborted()
    const start = performance.now()
    const cancel = () => complete(undefined, new Error('检查已停止。'))
    const complete = (access?: Permissions, error?: unknown) => {
      if (!pending.delete(ref)) return
      signal.removeEventListener('abort', cancel)
      clearTimeout(timer)
      const seconds = (performance.now() - start) / 1000
      if (access && seconds <= 30) resolve({ seconds, access })
      else reject(error || new Error('30 秒内没有收到对方回信。'))
    }
    const timer = setTimeout(() => complete(), 30000)
    pending.set(ref, { key: peerKey(peer), complete })
    signal.addEventListener('abort', cancel, { once: true })
    void send().catch((error) => complete(undefined, error))
  })
}
export function acceptCheck(peer: Peer, ref: string, access: Permissions) {
  const entry = pending.get(ref)
  if (entry?.key === peerKey(peer)) entry.complete(access)
}
export function cancelChecks() {
  for (const entry of pending.values()) entry.complete(undefined, new Error('设备连接已切换。'))
}
