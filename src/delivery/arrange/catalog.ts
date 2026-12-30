import { checkedFiles, type FileSet, type Source } from '../files'
import { priorRequest } from '../../core/recovery'
import { sourceSets } from '../source-review'
import { relativeName } from '../../code/files'
import type { ChatEntry, Thread } from '../../core/types'

export type Choice = {
  entry: string
  group: string
  title: string
  when: number
  index: number
  source: Source
  key: string
}
export type Selection = Choice & { path: string }
export const asItem = (item: Choice, path = item.source.path): Selection => ({ ...item, path })
const normalize = (s: string) => s.normalize('NFC').toLowerCase()
export const pathKey = (path: string) => normalize(path.trim().replaceAll('\\', '/').replace(/^\.\//, ''))
const token = (entry: string, group: string, index: number) => JSON.stringify([entry, group, index])
export function permitted(thread: Thread, entry: ChatEntry) {
  if (
    thread.origin ||
    thread.archived ||
    entry.approval ||
    entry.steps?.some((s) => s.name.startsWith('computer_')) ||
    thread.sourceUnavailable ||
    entry.role !== 'assistant' ||
    entry.state !== 'done' ||
    entry.windowTask ||
    entry.origin ||
    entry.sentBy ||
    entry.contextForeign ||
    entry.consultOnly
  )
    return false
  const question = priorRequest(thread, entry)
  return (
    !!question && !question.origin && !question.sentBy && !question.windowTask && !question.contextForeign
  )
}

export function collect(thread: Thread, target: string, bundle: string, limit = 32) {
  const list: Choice[] = []
  let seen = 0,
    more = false
  for (let i = thread.entries.length - 1; i >= 0; i--) {
    const m = thread.entries[i]
    if (
      m.role !== 'assistant' ||
      m.state !== 'done' ||
      (!m.outputs?.length && !/\x60{3}|~{3}|^\s*<(?:svg|html|\?xml|!doctype)/i.test(m.text))
    )
      continue
    if (++seen > limit && m.id !== target) {
      more = true
      continue
    }
    if (!permitted(thread, m)) continue
    for (const set of sourceSets(thread, m)) {
      if (!set.id || !Array.isArray(set.files) || set.files.length > 30) continue
      set.files.forEach((source, index) => {
        if (typeof source.text !== 'string' || typeof source.path !== 'string') return
        list.push({
          entry: m.id,
          group: set.id,
          title: set.title,
          when: m.at,
          index,
          source,
          key: token(m.id, set.id, index),
        })
      })
    }
  }
  const base = list.filter((c) => c.entry === target && c.group === bundle)
  return { base, list, more }
}

export function conflicts(selected: Selection[]) {
  const table = new Map<string, string>()
  const warnings = new Map<string, string>()
  for (const item of selected) {
    try {
      const path = relativeName(pathKey(item.path))
      const type = normalize(path)
      const prior = table.get(type)
      if (prior) {
        warnings.set(prior, '路径重复')
        warnings.set(item.key, '路径重复')
      } else table.set(type, item.key)
    } catch {
      warnings.set(item.key, '请填写有效的相对路径')
    }
  }
  for (const [path, key] of table) {
    const parts = path.split('/')
    while (parts.length > 1) {
      parts.pop()
      const same = table.get(parts.join('/'))
      if (same) {
        warnings.set(key, '目录与文件重名')
        warnings.set(same, '文件与目录重名')
      }
    }
  }
  return warnings
}

export function packed(selected: Selection[]) {
  if (!selected.length || selected.length > 30) return { error: '请选择 1 至 30 个文件。' }
  if (new Set(selected.map((x) => x.key)).size !== selected.length)
    return { error: '同一个版本只需选一次。' }
  if (conflicts(selected).size) return { error: '请先核对标记的路径。' }
  try {
    return { files: checkedFiles(selected.map((item) => ({ path: item.path, text: item.source.text }))) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : '请复核所选文件。' }
  }
}

export function sameFiles(a: Source[], b: Source[]) {
  return a.length === b.length && a.every((f, i) => f.path === b[i].path && f.text === b[i].text)
}

export function withoutLocalCopy(thread: Thread, entry: ChatEntry, copy: FileSet) {
  const host = thread.entries.find((m) => m.id === entry.id)
  const saved = host?.outputs?.find((s) => s.id === copy.id)
  if (
    !host ||
    !host.outputs ||
    !permitted(thread, host) ||
    host.at !== entry.at ||
    !copy.localCopy ||
    !saved?.localCopy ||
    saved.title !== copy.title ||
    !sameFiles(saved.files, copy.files) ||
    !host.outputs.some((s) => !s.localCopy)
  )
    throw Error('这份副本已变化，请从原回复重新打开。')
  return host.outputs.filter((s) => s !== saved)
}

/** Compute the next list from an up-to-date thread. This runs only after a
 * local click and never modifies a tool receipt, a source file or disk. */
export function assemble(
  thread: Thread,
  target: ChatEntry,
  bundle: FileSet,
  rows: Selection[],
  id: string,
  name: string,
) {
  const current = thread.entries.find((m) => m.id === target.id)
  if (!current || current.at !== target.at || !permitted(thread, current))
    throw Error('原对话已变化，请重新选择。')
  const lookup = new Map<string, FileSet[]>()
  const read = (id: string) => {
    const old = lookup.get(id)
    if (old) return old
    const m = thread.entries.find((entry) => entry.id === id)
    if (!m || !permitted(thread, m)) throw Error('来源已变化，请重新选择。')
    const sets = sourceSets(thread, m)
    lookup.set(id, sets)
    return sets
  }
  const sets = read(current.id)
  if (!sets.some((s) => s.id === bundle.id && sameFiles(s.files, bundle.files)))
    throw Error('当前文件已更新。')
  for (const row of rows) {
    const part = read(row.entry).find((s) => s.id === row.group)?.files[row.index]
    if (!part || part.path !== row.source.path || part.text !== row.source.text)
      throw Error('选中的内容已变化，请重新选择。')
  }
  const { files, error } = packed(rows)
  if (!files) throw Error(error)
  const title = name.trim()
  if (!title || title.length > 96 || /[\p{Cc}\p{Cf}]/u.test(title))
    throw Error('请填写 1 至 96 个可见字符的副本名称。')
  const copy: FileSet = { id, title, files, localCopy: true }
  if (!current.outputs?.length && sameFiles(files, bundle.files))
    return [{ ...bundle, title, extracted: true as const }]
  if (sets.some((s) => sameFiles(s.files, files)))
    throw Error('本轮已有内容相同的文件，请修改路径或选择其他文件。')
  const keep = current.outputs?.length
    ? current.outputs
    : sets.map((set) => ({ ...set, extracted: true as const }))
  return [...keep, copy]
}
