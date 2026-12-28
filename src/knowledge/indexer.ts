import type { Note } from '../core/types'
import { flushStudioItem, loadWork } from '../studio/library'
import { extractNote, extractWork, type Extraction, type IndexOptions } from './extract'
import { check, noteStamp, pause, workStamp } from './freshness'
import { replaceSource, type PostingBucket } from './storage'
import { bucketOf, termsOf } from './terms'
import type { KnowledgeSource } from './contract'

export const noteId = (id: string) => 'note:' + id
export const studioId = (id: string) => 'studio:' + id

async function writeIndex(
  source: Omit<KnowledgeSource, 'count'>,
  fingerprint: string,
  { parts, pages, unreadablePages }: Extraction,
  options: IndexOptions,
  workRevision?: number,
): Promise<KnowledgeSource> {
  const { scope, progress, signal, topicId } = options
  if (!parts.length) throw new Error('没有可检索的正文，请先填写内容后再添加。')
  if (parts.length > 50_000) throw new Error('单份来源超过 5 万个段落，请分成较小文件。')
  const lengths = new Uint16Array(parts.length)
  const maps = Array.from({ length: 32 }, () => new Map<string, number[]>())
  let size = 0
  for (const [ordinal, part] of parts.entries()) {
    if (ordinal % 96 === 0) {
      progress?.('编入索引 · ' + (ordinal + 1) + ' / ' + parts.length + ' 段')
      await pause(signal)
    }
    size += part.quote.length
    const counts = termsOf(part.quote)
    const label = part.label.replace(/ · 段 \d+$/, '')
    if (
      label &&
      !['笔记正文', '文稿正文'].includes(label) &&
      (part.kind === 'data' || part.locator?.offset !== undefined)
    )
      for (const term of termsOf(label).keys()) if (!counts.has(term)) counts.set(term, 1)
    for (const [term, count] of counts) {
      const bucket = maps[bucketOf(term)]
      if (!bucket.has(term)) bucket.set(term, [])
      bucket.get(term)!.push((ordinal << 8) | count)
      lengths[ordinal] += count
    }
  }
  const buckets: PostingBucket[] = []
  for (const [key, map] of maps.entries()) {
    const packed: PostingBucket = new Map()
    for (const [term, entries] of map) packed.set(term, Uint32Array.from(entries))
    map.clear()
    buckets.push(packed)
    if (key % 8 === 7) await pause(signal)
  }
  const current = { ...source, pages, unreadablePages, count: parts.length, size }
  const index = {
    source: current,
    lengths,
    fingerprint,
    indexed: Date.now(),
    workRevision,
    revision: crypto.randomUUID(),
  }
  progress?.('保存到本机')
  check(signal)
  await replaceSource(scope, index, parts, buckets, topicId)
  return current
}

export async function indexNote(note: Note, options: IndexOptions): Promise<KnowledgeSource> {
  check(options.signal)
  const source = {
    id: noteId(note.id),
    originId: note.id,
    title: note.title || '未命名笔记',
    kind: 'note' as const,
    updated: note.updated,
    project: note.project,
  }
  const extraction = extractNote(note)
  return writeIndex(source, await noteStamp(note), extraction, options)
}

export async function indexWork(id: string, options: IndexOptions): Promise<KnowledgeSource> {
  const { scope, signal } = options
  check(signal)
  await flushStudioItem(id, scope)
  const work = await loadWork(id, scope)
  const source = {
    id: studioId(id),
    originId: id,
    title: work.title,
    kind: work.kind,
    updated: work.updatedAt,
  }
  const extraction = await extractWork(work, options)
  check(signal)
  return writeIndex(source, await workStamp(work), extraction, options, work.revision)
}
