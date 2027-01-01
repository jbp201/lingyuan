import type { Thread } from '../../core/types'
import { scope, threadById, ui, useStoreStatus } from '../../core/app'
import { openEditor } from '../../studio/library'
import type { Draft } from '../../studio/session'
import type { StudioLocator } from '../../studio/contract'
import type { Paper, Work, Workbook } from '../../studio/model'

export type OfficeText = Paper | Workbook
export type Context = { id: string; thread: string }
export type StudioSource = {
  id: string
  thread?: never
  editor: Draft
  locate: (target: StudioLocator) => void
}
export type Source = Context | StudioSource
export type LocalItem = { id: string; title: string; updatedAt?: number; messageTime?: number }
export type Kind = OfficeText['kind']

/** Only an artifact still bound to this local conversation may initiate a chat
 * comparison. Candidate names come from that thread, never from a scan of
 * other conversations. A shelf search is a separate explicit user action. */
export function linked(t: Thread | undefined, id: string, kind: Kind) {
  return (
    !!t &&
    !t.origin &&
    t.entries.some(
      (e) =>
        e.role === 'assistant' &&
        !e.origin &&
        !e.contextForeign &&
        !e.sentBy &&
        !e.windowTask &&
        e.artifacts?.some((a) => a.kind === kind && a.id === id),
    )
  )
}
export function candidates(t: Thread, owner: string, id: string, kind: Kind) {
  const seen = new Set([id]),
    items: LocalItem[] = []
  function add(key: string, title: string, messageTime: number) {
    if (!key || seen.has(key)) return
    seen.add(key)
    items.push({ id: key, title, messageTime })
  }
  if (!linked(t, id, kind)) return []
  for (const e of [...t.entries].reverse()) {
    if (e.origin || e.contextForeign || e.sentBy || e.windowTask) continue
    if (e.role === 'assistant')
      for (const item of e.artifacts ?? []) if (item.kind === kind) add(item.id, item.title, e.at)
    if (e.role === 'user')
      for (const f of e.attachments ?? [])
        if (f.kind === 'studio' && f.work?.kind === kind && f.work.owner === owner && !f.work.selection)
          add(f.id, f.name, e.at)
  }
  return items
}
const changed = () => Error('文稿或工作簿已在别处修改或移除。请重新载入后核对。')
function editor(view: ReturnType<typeof openEditor>, work?: Work) {
  if (!view) return
  const info = view.read()
  if (info.status !== 'ready') throw Error('这份作品尚未保存。请等保存完成后再核对。')
  if (work && !same(work, info.work)) throw changed()
}
function same(
  work: Work,
  stored?: { kind: string; revision?: number; createdAt: number; updatedAt: number },
) {
  return (
    !!stored &&
    work.revision === stored.revision &&
    work.createdAt === stored.createdAt &&
    work.updatedAt === stored.updatedAt &&
    work.kind === stored.kind
  )
}
export function localSession<T extends OfficeText>(source: Source, kind: T['kind']) {
  const { thread, id } = source
  const state = useStoreStatus.getState()
  const owner = state.scope
  function active() {
    return (
      useStoreStatus.getState() === state &&
      state.ready &&
      scope() === owner &&
      (source.thread === undefined
        ? ui().page === 'studio' &&
          openEditor(id, owner) === source.editor &&
          source.editor.read().work.id === id
        : ui().page === 'thread' && ui().thread === thread && linked(threadById(source.thread), id, kind))
    )
  }
  const guard = () => {
    if (!active()) throw Error('对话或资料空间已切换，请重新打开。')
  }
  async function verify(work: Work<T>) {
    const { openEditor, studioRevision, loadWork } = await import('../../studio/library')
    guard()
    editor(openEditor(work.id, owner), work)
    const summary = await studioRevision(work.id, owner)
    guard()
    const stamp = summary && summary.revision === undefined ? await loadWork(work.id, owner) : summary
    guard()
    editor(openEditor(work.id, owner), work)
    if (!same(work, stamp)) throw changed()
  }
  async function load(key: string) {
    const { openEditor, loadWork } = await import('../../studio/library')
    guard()
    editor(openEditor(key, owner))
    const work = await loadWork(key, owner)
    guard()
    if (work.id !== key || work.kind !== kind || work.content.kind !== kind) throw changed()
    await verify(work as Work<T>)
    return work as Work<T>
  }
  return { owner, active, guard, verify, load }
}
