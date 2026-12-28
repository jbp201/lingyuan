import { data, id, scope, short, update, toast } from '../core/app'
import type { Note, NoteSnapshot } from '../core/types'
import { asMaterial } from '../core/material'
import { platform } from '../platform'

export function fresh(project?: string, title = '', content = ''): Note {
  const at = Date.now()
  return { id: id(), project, title, content, tags: [], created: at, updated: at }
}
export const titleOf = (n: Pick<Note, 'title' | 'content'>) =>
  n.title.trim() || short(n.content, 36) || '未命名笔记'
export const uniqueTags = (tags: string[]) => Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)))
export const previous = (n: Note): NoteSnapshot => ({
  title: n.title,
  content: n.content,
  project: n.project,
  tags: [...n.tags],
  at: n.updated,
})
export function pushHistory(n: Note) {
  const history = n.history || []
  const top = history[0]
  if (
    top &&
    top.title === n.title &&
    top.content === n.content &&
    top.project === n.project &&
    top.tags.join(',') === n.tags.join(',')
  )
    return history
  const list: NoteSnapshot[] = []
  let size = 0
  for (const row of [previous(n), ...history]) {
    size += row.content.length
    if (list.length && (list.length >= 12 || size > 1200000)) break
    list.push(row)
  }
  return list
}

export function writeNote(next: Note, base: Note | undefined, checkpoint: boolean) {
  const saved = data().notes.find((n) => n.id === next.id)
  const conflict = !!base && (saved?.updated !== base.updated || !saved)
  const item: Note = {
    ...next,
    id: conflict ? id() : next.id,
    title: titleOf(next) + (conflict ? ' · 恢复副本' : ''),
    tags: uniqueTags(next.tags),
    updated: Math.max(Date.now(), (saved?.updated || 0) + 1),
    history: saved && checkpoint ? pushHistory(saved) : next.history,
  }
  update((s) => ({ notes: [item, ...s.notes.filter((n) => n.id !== item.id)] }))
  if (conflict) toast('原笔记已发生变化，本次编辑已保存为副本。')
  return item
}
export function trashNote(note: Note) {
  update((s) => {
    const current = s.notes.find((n) => n.id === note.id)
    if (!current) return s
    return {
      notes: s.notes.filter((r) => r.id !== note.id),
      noteTrash: [{ ...current, removed: Date.now() }, ...s.noteTrash],
    }
  })
}
export function untrash(note: Note) {
  const item = { ...note, removed: undefined }
  if (!data().projects.some((p) => p.id === note.project)) item.project = undefined
  if (data().notes.some((n) => n.id === item.id)) item.id = id()
  update((s) => ({ notes: [item, ...s.notes], noteTrash: s.noteTrash.filter((n) => n.id !== note.id) }))
  return item
}
export function deletePermanently(note: Note) {
  update((s) => ({ noteTrash: s.noteTrash.filter((n) => n.id !== note.id) }))
}
export async function ingestFiles(
  files: File[],
  project: string | undefined,
  signal: AbortSignal,
  advance: (index: number) => void,
) {
  const owner = scope()
  let saved = 0
  const skipped: string[] = []
  const verify = () => {
    signal.throwIfAborted()
    if (owner !== scope()) throw new Error('账号已切换，导入已停止。')
  }
  for (const file of files) {
    verify()
    advance(saved + skipped.length + 1)
    try {
      const mat = await asMaterial(file)
      verify()
      const text =
        mat.text ||
        (mat.image && platform.recognizeText
          ? await platform.recognizeText(new Uint8Array(await file.arrayBuffer()))
          : '')
      verify()
      if (!text.trim()) {
        skipped.push(file.name)
        continue
      }
      const note = { ...fresh(project, file.name, text), source: file.name }
      update((s) => ({ notes: [note, ...s.notes] }))
      saved++
    } catch {
      verify()
      skipped.push(file.name)
    }
  }
  return { saved, skipped }
}

export const templates = [
  {
    name: '组会笔记',
    summary: '把讨论落到下一步',
    text: '## 本次进展\n\n\n## 仍待确认的问题\n\n\n## 讨论结论\n\n\n## 下一步\n\n- [ ] 负责人、交付物与日期\n',
  },
  {
    name: '文献精读',
    summary: '记录证据和页码',
    text: '## 来源\n\n作者、年份、题名、DOI\n\n## 研究问题与方法\n\n\n## 核心发现\n\n\n## 原句与页码\n\n> \n\n## 局限与我的判断\n\n',
  },
  {
    name: '课堂笔记',
    summary: '概念、例子与复习题',
    text: '## 关键概念\n\n\n## 我自己的例子\n\n\n## 易错点\n\n\n## 复习时回答\n\n1. \n',
  },
  {
    name: '工作交接',
    summary: '明确进度与依赖',
    text: '## 目标与当前状态\n\n\n## 已完成\n\n- [x] \n\n## 待处理\n\n- [ ] \n\n## 风险和依赖\n\n\n## 文件位置\n\n',
  },
]
