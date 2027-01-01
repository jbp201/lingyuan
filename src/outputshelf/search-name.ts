import { protectedGitName, relativeName } from '../code/files'
import type { ChatEntry, Thread } from '../core/types'
import { maskText } from '../shared/credential-preview'
import { fileStem } from '../studio/model'

const normalize = (text: string) => text.normalize('NFKC').toLocaleLowerCase()

// Keep metadata only. Do not read file bodies, infer code fences, inspect the
// filesystem, or make a remote offer searchable as an available local file.
const names = new WeakMap<ChatEntry, string[]>()
function fileNames(entry: ChatEntry) {
  const cached = names.get(entry)
  if (cached) return cached
  const list: string[] = []
  for (const set of entry.outputs || []) {
    if (!set?.id || !Array.isArray(set.files) || !set.files.length) continue
    const start = list.length
    for (const file of set.files) {
      try {
        const path = relativeName(file?.path)
        if (maskText(path) !== path) continue
        list.push(path.split('/').at(-1)!)
      } catch {
        // A malformed entry in an old conversation should not break search.
      }
    }
    if (
      list.length - start === set.files.length &&
      set.files.length > 1 &&
      typeof set.title === 'string' &&
      set.title &&
      !/[\\/]/.test(set.title) &&
      maskText(set.title) === set.title
    ) {
      const stem = fileStem(set.title.replace(/\.zip$/iu, ''))
      if (!protectedGitName(stem) && !protectedGitName(stem + '.txt')) list.push(stem + '.zip')
    }
  }
  names.set(entry, list)
  return list
}

export function findDelivery(thread: Thread, entry: ChatEntry, terms: string[]) {
  if (
    !terms.length ||
    thread.origin ||
    thread.sourceUnavailable ||
    entry.role !== 'assistant' ||
    entry.windowTask ||
    entry.origin ||
    !Array.isArray(entry.outputs) ||
    !entry.outputs.length
  )
    return
  const words = terms.map(normalize)
  return fileNames(entry).find((name) => {
    const value = normalize(name)
    return words.every((word) => value.includes(word))
  })
}

export function latestDelivery(thread: Thread, terms: string[]) {
  if (!terms.length || thread.origin || thread.sourceUnavailable) return
  for (let index = thread.entries.length - 1; index >= 0; index--) {
    const entry = thread.entries[index]
    const name = findDelivery(thread, entry, terms)
    if (name) return { index, entry: entry.id, name }
  }
}
