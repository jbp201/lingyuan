import { data, go, id, newChat, openStudio, saveLocal, scope, show, toast, update, warn } from '../core/app'
import type { Project } from '../core/types'
import { studioMaterial } from '../core/material'
import { notifyThread, busy } from '../core/runner'
import { fresh } from '../notes/library'
import { selectionLimit, snapshotText, type LocalText } from '../materials/text'
import type { LocalItem } from '../transfer/contracts'
import { planner } from '../planner/store'
import type { StudioKind } from '../studio/contract'
import { usePlanJobs } from '../plans/actions'
import type { Tab } from './model'

export function activeProject(key: string) {
  const project = data().projects.find((p) => p.id === key)
  if (!project) throw Error('项目已移除，请重新选择。')
  return project
}
export function changeProject(key: string, patch: Partial<Project>) {
  const existing = activeProject(key)
  update((s) => ({
    projects: s.projects.map((p) =>
      p.id !== key ? p : { ...existing, ...patch, id: key, updated: Math.max(Date.now(), p.updated + 1) },
    ),
  }))
}
export function openSpace(project?: string, tab: Tab = 'overview') {
  show({ project, projectTab: tab })
}

export function addNotes(project: string, files: LocalText[]) {
  activeProject(project)
  const notes = files.map((file) => ({
    ...fresh(project, file.name, file.text),
    tags: ['项目资料'],
    source: file.name,
  }))
  update((s) => ({ notes: [...notes, ...s.notes] }))
  void saveLocal().catch(warn)
  toast('已添加 ' + notes.length + ' 份独立笔记。')
}
export function clearLinks(key: string, remove: string[]) {
  const p = activeProject(key)
  const retain = (value: string) => !remove.includes(value)
  changeProject(p.id, { linked: p.linked?.filter(retain), pinnedSources: p.pinnedSources?.filter(retain) })
}
export function linkItems(key: string, items: string[]) {
  const current = activeProject(key)
  changeProject(key, {
    linked: [...new Set([...(current.linked || []), ...items])],
    hiddenResults: current.hiddenResults?.filter((k) => !items.includes(k)),
  })
  toast('已关联 ' + items.length + ' 项，原件位置不变。')
}
export function unlink(key: string, item: LocalItem) {
  const p = activeProject(key)
  const retain = (k: string) => k !== item.key
  changeProject(key, {
    linked: p.linked?.filter(retain),
    pinnedSources: p.pinnedSources?.filter(retain),
    hiddenResults: [...new Set([...(p.hiddenResults || []), item.key])],
  })
  toast('已从项目资料页移除。原件仍在，可再次关联。')
}
export function togglePin(key: string, item: LocalItem) {
  const current = activeProject(key)
  const pinned = new Set(current.pinnedSources)
  if (pinned.has(item.key)) pinned.delete(item.key)
  else {
    if (pinned.size >= selectionLimit)
      return toast('最多固定 ' + selectionLimit + ' 份常用资料，请先取消其他固定。', 'alert')
    pinned.add(item.key)
  }
  changeProject(key, { pinnedSources: [...pinned] })
}
export async function dissolve(project: string) {
  const owner = scope()
  const tasks = planner(owner)
  await tasks.load()
  if (owner !== scope()) return
  activeProject(project)
  const related = data().threads.filter((t) => t.project === project)
  if (related.some((t) => busy(t) || usePlanJobs.getState().active[t.id]))
    throw Error('项目内还有正在运行的任务，请先结束或停止它们。')
  const calendar = tasks.read().items
  const links = calendar.filter((t) => t.project === project)
  // Keep appointments. A duplicate check in the planner protects any unrelated entry at the same time.
  if (links.length)
    await tasks.apply(links.map((t) => ({ next: { ...t, project: undefined }, previous: t.updated })))
  if (owner !== scope()) return
  const current = activeProject(project)
  update((s) => ({
    projects: s.projects.filter((p) => p.id !== project),
    threads: s.threads.map((t) =>
      t.project === project
        ? {
            ...t,
            project: undefined,
            chatBinding: t.chatBinding || current.chatBinding,
            updated: Math.max(Date.now(), t.updated + 1),
          }
        : t,
    ),
    notes: s.notes.map((n) =>
      n.project === project
        ? { ...n, project: undefined, updated: Math.max(Date.now(), n.updated + 1) }
        : n,
    ),
  }))
  for (const t of related) notifyThread(t.id, true)
  openSpace()
  await saveLocal()
}
export function openItem(item: LocalItem) {
  if (item.kind === 'note') go('library', { noteId: item.originId, project: item.project })
  else if (item.kind === 'board') go('board', { boardRequest: { id: id(), itemId: item.originId } })
  else if (String(item.kind) === 'reading') openStudio()
  else openStudio({ kind: item.kind as StudioKind, itemId: item.originId })
}
export const readable = (item: LocalItem) => item.kind !== 'board' && String(item.kind) !== 'reading'
export async function readItems(project: string, list: LocalItem[]): Promise<LocalText[]> {
  const owner = scope()
  if (list.length > selectionLimit) throw Error('一次最多使用 ' + selectionLimit + ' 份资料。')
  const result: LocalText[] = []
  for (const item of list) {
    if (owner !== scope()) throw Error('账号已切换，请重新选择资料。')
    activeProject(project)
    if (!readable(item)) throw Error('请选择可以直接读取文字的资料。')
    if (item.kind === 'note') {
      const note = data().notes.find((n) => n.id === item.originId)
      if (!note) throw Error('笔记「' + item.title + '」已移除，请重新选择。')
      result.push(
        snapshotText({
          kind: 'note',
          id: '',
          name: note.title || item.title,
          text: note.content,
          size: note.content.length,
        }),
      )
    } else result.push(snapshotText(await studioMaterial(item.originId, item.title)))
  }
  if (owner !== scope()) throw Error('账号已切换。')
  return result
}
export function askWith(project: string, attachments: LocalText[]) {
  activeProject(project)
  newChat('', { project, attachments })
}
export function deliver(project: string, keys: string[]) {
  const p = activeProject(project)
  if (!keys.length) return toast('请先选择要交付的作品。', 'alert')
  go('transfer', { delivery: { id: id(), title: p.title, keys, from: '项目空间' } })
}
