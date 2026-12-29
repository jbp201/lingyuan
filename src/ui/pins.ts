import { useMemo } from 'react'
import { data, openThread, saveLocal, toast, update, useData, warn } from '../core/app'
import type { Data, Thread } from '../core/types'
import { MessageSquareText, MessagesSquare } from 'lucide-react'
import type { Result } from './search-index'

export const pinChat = (thread: string, entry?: string) =>
  'thread/' + encodeURIComponent(thread) + (entry ? '/' + encodeURIComponent(entry) : '')
export const pinForm = (id: string) => 'form/' + id
const byForm = (key: string) => key.startsWith('form/')
function ordered(keys: Data['homePins'], forms: Data['taskForms']) {
  const linked = new Set(
    forms
      .filter((t) => t.pinned)
      .sort((a, b) => b.updated - a.updated)
      .map((t) => pinForm(t.id)),
  )
  return [...new Set([...(keys || []).filter((key) => !byForm(key) || linked.has(key)), ...linked])]
}
export function useHomePins() {
  const keys = useData((d) => d.homePins),
    forms = useData((d) => d.taskForms)
  return useMemo(() => ordered(keys, forms), [keys, forms])
}
export function setPins(keys: string[]) {
  const next = Array.from(new Set(keys))
  const present = new Set(next.filter(byForm))
  update((s) => ({
    homePins: next,
    taskForms: s.taskForms.map((t) =>
      !!t.pinned === present.has(pinForm(t.id)) ? t : { ...t, pinned: !t.pinned },
    ),
  }))
  return saveLocal()
}
export function togglePin(key: string) {
  const d = data(),
    keys = ordered(d.homePins, d.taskForms)
  const included = keys.includes(key)
  void setPins(included ? keys.filter((k) => k !== key) : [key, ...keys])
    .then(() => toast(included ? '已从首页取消固定。' : '已固定到工作台首页。'))
    .catch(warn)
}

export function pinKey(result?: Result) {
  if (!result) return
  if (result.group === '对话') return result.homeKey
  if (['作品', '项目', '笔记', '日程', '模板'].includes(result.group)) return result.key
}
export function chatTiles(threads: Thread[], keys: string[]) {
  const items: Result[] = []
  const wanted = new Set(keys)
  const byThread = new Map(threads.map((t) => [t.id, t]))
  for (const t of threads) {
    const key = pinChat(t.id)
    if (t.archived && !wanted.has(key)) continue
    items.push({
      key,
      homeKey: key,
      title: t.title,
      group: '对话',
      icon: MessageSquareText,
      at: t.updated,
      note: t.origin?.name || '打开对话',
      open: () => openThread(t.id),
    })
  }
  for (const key of keys) {
    if (!key.startsWith('thread/')) continue
    const [, thread, entry] = key.split('/')
    if (!entry) continue
    const t = byThread.get(decodeURIComponent(thread))
    if (!t) continue
    const at = decodeURIComponent(entry)
    const index = t.entries.findIndex((m) => m.id === at)
    if (index < 0) continue
    const m = t.entries[index]
    items.push({
      key,
      homeKey: key,
      group: '对话',
      title: t.title,
      at: m.at,
      icon: MessagesSquare,
      note: '第 ' + (index + 1) + ' 条 · ' + (m.role === 'user' ? '提问' : '回答'),
      open: () => openThread(t.id, at),
    })
  }
  return items
}
