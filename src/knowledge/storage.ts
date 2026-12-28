import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { KnowledgeHit, KnowledgeSource } from './contract'
import { hitId, type Passage } from './chunks'

export interface IndexedSource {
  source: KnowledgeSource
  lengths: Uint16Array
  indexed: number
  fingerprint: string
  revision: string
  workRevision?: number
}
export interface Topic {
  id: string
  title: string
  description: string
  project?: string
  sourceIds: string[]
  created: number
  updated: number
}
export interface Evidence {
  hit: KnowledgeHit
  memo: string
  created: number
  updated: number
}

export type PostingBucket = Map<string, Uint32Array>
type SourceKey = [string, string]
type ChunkKey = [string, string, number]
interface KnowledgeDB extends DBSchema {
  sources: { key: SourceKey; value: IndexedSource }
  passages: { key: ChunkKey; value: Passage[] }
  buckets: { key: ChunkKey; value: PostingBucket }
  topics: { key: SourceKey; value: Topic }
  cards: { key: SourceKey; value: Evidence }
}

const batch = 24
let database: Promise<IDBPDatabase<KnowledgeDB>> | undefined
function db() {
  if (!database) {
    database = openDB<KnowledgeDB>('lingyuan.knowledge', 1, {
      upgrade(store) {
        store.createObjectStore('sources')
        store.createObjectStore('passages')
        store.createObjectStore('buckets')
        store.createObjectStore('topics')
        store.createObjectStore('cards')
      },
      terminated() {
        database = undefined
      },
    }).catch((error) => {
      database = undefined
      throw error
    })
  }
  return database
}

const inScope = (scope: string) => IDBKeyRange.bound([scope], [scope, []])
const inSource = (scope: string, id: string) => IDBKeyRange.bound([scope, id], [scope, id, []])

export async function sources(scope: string): Promise<IndexedSource[]> {
  return (await (await db()).getAll('sources', inScope(scope))).sort((a, b) => b.indexed - a.indexed)
}

export async function chosenSources(scope: string, ids: readonly string[]) {
  if (!ids.length) return []
  const tx = (await db()).transaction('sources', 'readonly')
  const values = await Promise.all([...new Set(ids)].map((id) => tx.store.get([scope, id])))
  return values.filter((s): s is IndexedSource => !!s)
}

export async function replaceSource(
  scope: string,
  index: IndexedSource,
  parts: Passage[],
  buckets: PostingBucket[],
  topicId?: string,
) {
  const tx = (await db()).transaction(['sources', 'passages', 'buckets', 'topics', 'cards'], 'readwrite')
  const id = index.source.id
  const old = inSource(scope, id)
  const work: Promise<unknown>[] = [
    tx.objectStore('passages').delete(old),
    tx.objectStore('buckets').delete(old),
    tx.objectStore('sources').put(index, [scope, id]),
  ]
  for (let i = 0; i < parts.length; i += batch) {
    work.push(tx.objectStore('passages').put(parts.slice(i, i + batch), [scope, id, Math.floor(i / batch)]))
  }
  buckets.forEach((bucket, i) => {
    if (bucket.size) work.push(tx.objectStore('buckets').put(bucket, [scope, id, i]))
  })
  // A rebuild can keep an annotation only when the same words are still at the same location.
  // Other saved excerpts stay available as explicitly marked historical snapshots.
  const saved = tx.objectStore('cards')
  work.push(
    saved.getAll(inScope(scope)).then(async (cards) => {
      const keep: Promise<unknown>[] = []
      for (const card of cards) {
        const { hit } = card
        if (hit.source.id !== id || hit.ordinal === undefined) continue
        const part = parts[hit.ordinal]
        if (
          !part ||
          part.quote !== hit.quote ||
          part.label !== hit.label ||
          part.kind !== hit.kind ||
          JSON.stringify(part.locator) !== JSON.stringify(hit.locator)
        )
          continue
        const nextId = hitId(id, hit.ordinal, index.revision)
        const next = {
          ...hit,
          ...part,
          url: part.url,
          id: nextId,
          source: index.source,
          revision: index.revision,
        }
        keep.push(saved.delete([scope, hit.id]), saved.put({ ...card, hit: next }, [scope, nextId]))
      }
      await Promise.all(keep)
    }),
  )
  if (topicId) {
    work.push(
      tx
        .objectStore('topics')
        .get([scope, topicId])
        .then(async (topic) => {
          if (topic && !topic.sourceIds.includes(id)) {
            await tx
              .objectStore('topics')
              .put({ ...topic, sourceIds: [...topic.sourceIds, id], updated: Date.now() }, [scope, topicId])
          }
        }),
    )
  }
  await Promise.all([...work, tx.done])
}

export async function removeSource(scope: string, id: string) {
  const tx = (await db()).transaction(['sources', 'passages', 'buckets', 'topics', 'cards'], 'readwrite')
  const work: Promise<unknown>[] = [
    tx.objectStore('sources').delete([scope, id]),
    tx.objectStore('passages').delete(inSource(scope, id)),
    tx.objectStore('buckets').delete(inSource(scope, id)),
  ]
  work.push(
    tx
      .objectStore('topics')
      .getAll(inScope(scope))
      .then(async (entries) => {
        await Promise.all(
          entries
            .filter((t) => t.sourceIds.includes(id))
            .map((t) =>
              tx
                .objectStore('topics')
                .put({ ...t, sourceIds: t.sourceIds.filter((k) => k !== id) }, [scope, t.id]),
            ),
        )
      }),
  )
  work.push(
    tx
      .objectStore('cards')
      .getAll(inScope(scope))
      .then(async (cards) => {
        await Promise.all(
          cards
            .filter((c) => c.hit.source.id === id)
            .map((c) => tx.objectStore('cards').delete([scope, c.hit.id])),
        )
      }),
  )
  await Promise.all([...work, tx.done])
}

export async function readBuckets(scope: string, index: IndexedSource, keys: number[]) {
  const tx = (await db()).transaction(['sources', 'buckets'], 'readonly')
  const id = index.source.id
  const [fresh, ...data] = await Promise.all([
    tx.objectStore('sources').get([scope, id]),
    ...keys.map((key) => tx.objectStore('buckets').get([scope, id, key])),
  ] as const)
  if (fresh?.revision !== index.revision) return []
  return data.filter((entry): entry is PostingBucket => !!entry)
}

export async function readParts(
  scope: string,
  index: IndexedSource,
  ordinals: number[],
): Promise<Map<number, Passage>> {
  const id = index.source.id
  const groups = new Set(
    ordinals.filter((n) => n >= 0 && n < index.source.count).map((n) => Math.floor(n / batch)),
  )
  const result = new Map<number, Passage>()
  if (!groups.size) return result
  const tx = (await db()).transaction(['sources', 'passages'], 'readonly')
  const fresh = tx.objectStore('sources').get([scope, id])
  await Promise.all(
    [...groups].map(async (group) => {
      const rows = await tx.objectStore('passages').get([scope, id, group])
      rows?.forEach((item, n) => result.set(group * batch + n, item))
    }),
  )
  if ((await fresh)?.revision !== index.revision) result.clear()
  return result
}

export async function topics(scope: string): Promise<Topic[]> {
  return (await (await db()).getAll('topics', inScope(scope))).sort((a, b) => b.updated - a.updated)
}

export async function saveTopic(scope: string, topic: Topic) {
  await (
    await db()
  ).put('topics', { ...topic, sourceIds: [...new Set(topic.sourceIds)], updated: Date.now() }, [
    scope,
    topic.id,
  ])
}
export async function removeTopic(scope: string, id: string) {
  await (await db()).delete('topics', [scope, id])
}
export async function cards(scope: string): Promise<Evidence[]> {
  return (await (await db()).getAll('cards', inScope(scope))).sort((a, b) => b.updated - a.updated)
}
export async function pin(scope: string, card: Evidence) {
  const tx = (await db()).transaction(['sources', 'cards'], 'readwrite')
  const index = await tx.objectStore('sources').get([scope, card.hit.source.id])
  if (!index || index.revision !== card.hit.revision) throw new Error('来源已更新，请重新选择片段。')
  await tx.objectStore('cards').put(card, [scope, card.hit.id])
  await tx.done
}
export async function unpin(scope: string, id: string) {
  await (await db()).delete('cards', [scope, id])
}

/** Called only by an explicit local data reset. The original notes and works live elsewhere. */
export async function clearKnowledge(scope: string) {
  const stores = ['sources', 'passages', 'buckets', 'topics', 'cards'] as const
  const tx = (await db()).transaction([...stores], 'readwrite')
  await Promise.all([...stores.map((store) => tx.objectStore(store).delete(inScope(scope))), tx.done])
  await (await import('./review/library')).clearReviews(scope)
}

export async function includeSource(scope: string, topicId: string, sourceId: string) {
  const tx = (await db()).transaction('topics', 'readwrite')
  const topic = await tx.store.get([scope, topicId])
  if (!topic) throw new Error('该专题已删除。')
  if (!topic.sourceIds.includes(sourceId))
    await tx.store.put({ ...topic, sourceIds: [...topic.sourceIds, sourceId], updated: Date.now() }, [
      scope,
      topicId,
    ])
  await tx.done
}
