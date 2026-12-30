import { scope, useStoreStatus } from '../../../core/app'
import { listStudioItems, loadWork, openEditor, studioRevision } from '../../library'
import { publicSource } from '../../research/citations'
import type { Candidate } from './changes'

export function active(owner: string, signal?: AbortSignal) {
  if (!owner || signal?.aborted || scope() !== owner || !useStoreStatus.getState().ready)
    throw Error('已退出本次核对。')
}
export async function shelves(owner: string, signal: AbortSignal) {
  active(owner, signal)
  const items = await listStudioItems(owner)
  active(owner, signal)
  return items.filter((s) => s.kind === 'research').map(({ id, title }) => ({ id, title }))
}
async function library(id: string, owner: string, signal: AbortSignal) {
  const check = () => {
    active(owner, signal)
    const view = openEditor(id, owner)?.read()
    if (view && view.status !== 'ready') throw Error('文献库仍有修改未保存。请先保存再选择。')
  }
  check()
  const work = await loadWork(id, owner)
  check()
  const stamp = await studioRevision(id, owner)
  check()
  if (
    !stamp ||
    stamp.kind !== 'research' ||
    work.id !== id ||
    work.content.kind !== 'research' ||
    stamp.createdAt !== work.createdAt ||
    stamp.updatedAt !== work.updatedAt ||
    (stamp.revision !== undefined && stamp.revision !== work.revision)
  )
    throw Error('文献库已变化，请重新选择。')
  const { createdAt, updatedAt, revision, title } = work
  return { book: { id, createdAt, updatedAt, revision, title }, sources: work.content.sources }
}
export async function choices(id: string, owner: string, signal: AbortSignal): Promise<Candidate[]> {
  const { book, sources } = await library(id, owner, signal)
  return sources.map((s, index) => ({ source: publicSource(s), catalog: { ...book, index } }))
}
export async function verify(candidate: Candidate, owner: string, signal: AbortSignal) {
  active(owner, signal)
  const c = candidate.catalog
  if (!c) return
  const { book, sources } = await library(c.id, owner, signal)
  const current = sources[c.index]
  if (
    !current ||
    c.createdAt !== book.createdAt ||
    c.updatedAt !== book.updatedAt ||
    c.revision !== book.revision ||
    JSON.stringify(publicSource(current)) !== JSON.stringify(candidate.source)
  )
    throw Error('原文献库已变化，请重新选择。')
}
