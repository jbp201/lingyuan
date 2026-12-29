import { studyStore } from '../studio/reading/archive'
import type { LocalItem } from './contracts'
import { keyOf } from './shared'

export { readingChanged } from '../studio/reading/archive'

/** Lightweight project inventory. No PDF processing or note text is needed here. */
export async function listReadingItems(scope: string): Promise<LocalItem[]> {
  const entries = await studyStore(scope).summaries()
  return entries.map(({ id, title, updated, files, clips }) => ({
    key: keyOf('reading', id),
    kind: 'reading',
    originId: id,
    title,
    updated,
    detail: `${files} 份资料 · ${clips} 条研读笔记`,
  }))
}
