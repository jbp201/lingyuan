import { data, scope, threadById } from '../core/app'
import type { Artifact } from '../core/types'
import type { HandOff, PeerRef } from './wire'
import { downloadLocal } from './local'

// Resolve the request only through a locally created result in the named shared thread.
// Peer-provided titles, paths and arbitrary work IDs never select a local file.
export function ownedResult(thread: string, entry: string, work: string): Artifact | undefined {
  const t = threadById(thread)
  if (!t || t.origin || t.private || !data().syncConversations) return
  return t.entries
    .find((m) => m.id === entry && m.role === 'assistant')
    ?.artifacts?.find((a) => a.id === work)
}
export async function packResult(item: HandOff) {
  const w = item.work
  const owner = scope()
  if (!item.thread || !w || !ownedResult(item.thread, w.entry, w.id))
    throw new Error('原作品已移除或对话已停止共享。')
  const { exportStudioItem } = await import('../studio/transfer')
  const bytes = await exportStudioItem(w.id, owner)
  if (scope() !== owner || !ownedResult(item.thread, w.entry, w.id)) throw new Error('已停止共享。')
  return { name: w.title.slice(0, 98) + '.lywork', bytes }
}
export async function importResult(
  peer: PeerRef,
  file: string,
  accountFile: () => Promise<Uint8Array>,
  existing?: Artifact,
): Promise<Artifact> {
  const owner = scope()
  const { listStudioItems } = await import('../studio/library')
  if (existing && (await listStudioItems(owner)).some((i) => i.id === existing.id)) return existing
  if (owner !== scope()) throw new Error('账号已切换。')
  const bytes = peer.channel === 'lan' ? await downloadLocal(peer.device, file) : await accountFile()
  const { restoreStudioItem } = await import('../studio/transfer')
  if (owner !== scope()) throw new Error('账号已切换。')
  const copy = await restoreStudioItem(bytes, owner)
  return { id: copy.id, title: copy.title, kind: copy.kind }
}
