import { data, scope, threadById } from '../core/app'
import type { Artifact, SharedResult } from '../core/types'
import { sharedResults, type HandOff, type PeerRef } from './wire'
import type { DeckSelection } from '../study/handoff'
import { downloadLocal } from './local'

// Resolve the request only through a locally created result in the named shared thread.
// Peer-provided titles, paths and arbitrary work IDs never select a local file.
export function ownedResult(thread: string, entry: string, work: string): SharedResult | undefined {
  const t = threadById(thread)
  if (!t || t.origin || t.private || !data().syncConversations) return
  const message = t.entries.find((m) => m.id === entry && m.role === 'assistant')
  return message && sharedResults(message).find((a) => a.id === work)
}
export async function packResult(item: HandOff, choice?: DeckSelection) {
  const w = item.work
  const owner = scope()
  if (!item.thread || !w || ownedResult(item.thread, w.entry, w.id)?.kind !== w.kind)
    throw new Error('原作品已移除或对话已停止共享。')
  if (w.kind === 'study') {
    if (!choice || choice.request !== item.id) throw Error('请在本机核对要分享的卡片。')
    const { selectedFile } = await import('../study/handoff')
    const file = await selectedFile(owner, w.id, choice)
    if (scope() !== owner || ownedResult(item.thread, w.entry, w.id)?.kind !== 'study')
      throw Error('已停止共享。')
    return file
  }
  const { exportStudioItem } = await import('../studio/transfer')
  const bytes = await exportStudioItem(w.id, owner)
  if (scope() !== owner || !ownedResult(item.thread, w.entry, w.id)) throw new Error('已停止共享。')
  return { name: w.title.slice(0, 98) + '.lywork', bytes, mime: 'application/zip' }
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
