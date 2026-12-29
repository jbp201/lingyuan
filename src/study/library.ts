import { GraduationCap } from 'lucide-react'
import { scope, go, id } from '../core/app'
import { readData, readParts, commitParts } from '../core/storage'
import type { Result } from '../ui/search-index'
import { describe, dueCount, limits } from './core'
import type { Card, Deck, Index } from './types'

// The encrypted index holds no card bodies. Rating a single card rewrites
// only its own block and the index in the same local transaction.
export const shelf = (owner: string) => 'study/v1/' + owner
let writes = Promise.resolve()
const verify = (owner: string) => {
  if (scope() !== owner) throw Error('资料空间已切换，请重新打开。')
}
export async function books(owner: string) {
  await writes
  verify(owner)
  return readData<Index[]>(shelf(owner), [])
}
export async function loadBook(owner: string, id: string) {
  const list = await books(owner)
  const row = list.find((t) => t.id === id)
  if (!row) throw Error('找不到该卡组，可能已被删除。')
  const { ids, fresh: _, available: __, due: ___, ...part } = row
  const records = await readParts(shelf(owner), ids)
  verify(owner)
  const cards = ids.map((k) => records.get(k) as Card)
  return { ...part, cards }
}
type Saved = { list: Index[]; value: Deck }
export async function writeBook(
  owner: string,
  base: Deck | undefined,
  value: Deck,
  drop = false,
): Promise<Saved> {
  const op = writes.then(async () => {
    verify(owner)
    const path = shelf(owner)
    const list = await readData<Index[]>(path, [])
    const current = list.find((it) => it.id === value.id)
    if (current?.updated !== base?.updated || (base && base.id !== value.id))
      throw Error('卡组已有其他改动，请重新打开后再试。')
    const title = value.title.trim()
    if (!title || title.length > limits.title || /[\r\n\0]/.test(title))
      throw Error('请给卡组填写不超过 80 字符的单行标题。')
    const previous = new Map((base?.cards || []).map((c) => [c.id, c]))
    const changes = new Map<string, Card | null>()
    const saved = { ...value, title, updated: Math.max(Date.now(), (current?.updated || 0) + 1) }
    if (saved.resume) {
      const active = new Set(saved.cards.filter((c) => !c.paused).map((c) => c.id))
      const ids = saved.resume.ids.filter((k) => active.has(k))
      const answers = saved.resume.answers?.filter((a) => active.has(a.id))
      saved.resume = ids.length > (answers?.length || 0) ? { ...saved.resume, ids, answers } : undefined
    }
    const next = list.filter((it) => it.id !== value.id)
    if (!drop) {
      next.unshift(describe(saved))
      for (const item of saved.cards) {
        if (previous.get(item.id) !== item) changes.set(item.id, item)
        previous.delete(item.id)
      }
    }
    for (const key of previous.keys()) changes.set(key, null)
    verify(owner)
    await commitParts(path, next, changes)
    window.dispatchEvent(new CustomEvent('lingyuan:study-changed', { detail: owner }))
    return { list: next, value: saved }
  })
  writes = op.then(
    () => {},
    () => {},
  )
  return op
}
window.addEventListener('lingyuan:flush', (e) =>
  (e as CustomEvent<{ waitUntil: (work: Promise<unknown>) => void }>).detail?.waitUntil(writes),
)

export async function studyIndex(owner: string): Promise<Result[]> {
  const now = Date.now()
  return (await books(owner)).map((book) => ({
    group: '作品',
    key: 'study/' + book.id,
    icon: GraduationCap,
    title: book.title,
    note: '学习卡片 · ' + book.ids.length + ' 张 · 可复习 ' + dueCount(book, now) + ' 张',
    words: '卡组 复习 闪卡 记忆 自测',
    at: book.updated,
    open: () => go('study', { studyRequest: { id: id(), deck: book.id } }),
  }))
}
