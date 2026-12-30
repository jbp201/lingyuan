import { readData, writeData } from '../core/storage'
import type { Book } from './model'
import { bookProblem, emptyBook, parseBook, storageKey } from './model'
import type { IssueMap } from './files'

// Share only local invalidations and health flags between open editing
// surfaces. Guide bodies are not placed in global chat or synchronization state.
const writes = new Map<string, Promise<unknown>>()
const revisions = new Map<string, string>()
const reports = new Map<string, { revision: string; issues: IssueMap }>()
const listeners = new Set<() => void>()
let serial = 0
function changed() {
  serial++
  for (const run of listeners) run()
}
export const guideSerial = () => serial
export function listenGuides(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
if (typeof window !== 'undefined')
  window.addEventListener('lingyuan:scope-leave', () => {
    reports.clear()
    revisions.clear()
    changed()
  })
export function knownIssues(book: Book): IssueMap {
  const record = reports.get(storageKey(book.owner, book.folder))
  return record?.revision === book.revision ? record.issues : Object.create(null)
}
export function recordIssues(book: Book, checked: readonly string[], issues: IssueMap) {
  const key = storageKey(book.owner, book.folder)
  const previous = knownIssues(book)
  const next: IssueMap = { ...previous }
  for (const id of checked) delete next[id]
  Object.assign(next, issues)
  if (JSON.stringify(next) === JSON.stringify(previous)) return
  reports.set(key, { revision: book.revision, issues: next })
  changed()
}
export async function readBook(owner: string, folder: string): Promise<Book | null> {
  const key = storageKey(owner, folder)
  await writes.get(key)
  const value = await readData<unknown>(key, null)
  return value === null ? null : parseBook(value, owner, folder)
}
export function saving(book: Book) {
  return writes.has(storageKey(book.owner, book.folder))
}
export function unchanged(book: Book) {
  const current = revisions.get(storageKey(book.owner, book.folder))
  return !saving(book) && (current === undefined || current === book.revision)
}

/** Require a new review for any enabled addition, edit, reorder, wider
 * scope or resumption. Pure removals and pausing remain one-step actions. */
export function needsReview(old: Book, next: Book) {
  const enabled = next.rows.filter((row) => row.enabled)
  if (next.paused || !enabled.length) return false
  if (old.paused || JSON.stringify(old.target) !== JSON.stringify(next.target)) return true
  const kept = new Set(enabled.map((row) => row.id))
  const prior = old.rows.filter((row) => row.enabled && kept.has(row.id))
  return JSON.stringify(prior) !== JSON.stringify(enabled)
}
export async function saveBook(old: Book, next: Book, approved: boolean, assertLive: () => void) {
  const { owner, folder } = old
  const key = storageKey(owner, folder)
  const edit = structuredClone(next)
  const operation = (writes.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      assertLive()
      const raw = await readData<unknown>(key, null)
      assertLive()
      const current = raw === null ? null : parseBook(raw, owner, folder)
      if (
        (current?.revision ?? '') !== old.revision ||
        edit.owner !== owner ||
        edit.folder !== folder ||
        edit.projectKind !== old.projectKind
      )
        throw Error('其他页面已更新约定，请先关闭并重新打开。')
      const issue = bookProblem(edit)
      if (issue) throw Error(issue)
      if (!approved && needsReview(current ?? emptyBook(owner, folder, old.projectKind), edit))
        throw Error('请先核对准备启用的全部内容。')
      const value: Book = { ...edit, revision: crypto.randomUUID(), updated: Date.now() }
      const remove = !edit.rows.length
      await writeData(key, remove ? null : value)
      assertLive()
      revisions.set(key, remove ? '' : value.revision)
      const safe = Object.fromEntries(
        value.rows
          .filter((row) => row.enabled && !approved && knownIssues(old)[row.id])
          .map((row) => [row.id, knownIssues(old)[row.id]]),
      )
      if (remove || !Object.keys(safe).length) reports.delete(key)
      else reports.set(key, { revision: value.revision, issues: safe })
      changed()
      return remove ? null : value
    })
  writes.set(key, operation)
  try {
    return await operation
  } finally {
    if (writes.get(key) === operation) writes.delete(key)
  }
}

/** For a caller that already completed permanent deletion of a local
 * project. Never touches AGENTS.md or any file in the project directory. */
export async function removeFolderGuides(owner: string, folder: string) {
  const key = storageKey(owner, folder)
  const operation = (writes.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await writeData(key, null)
      revisions.set(key, '')
      reports.delete(key)
      changed()
    })
  writes.set(key, operation)
  try {
    await operation
  } finally {
    if (writes.get(key) === operation) writes.delete(key)
  }
}
