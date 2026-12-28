import type { KnowledgeHit, KnowledgeSearchOptions, KnowledgeSource } from './contract'
import { hitId, type Passage } from './chunks'
import { availability, check, pause } from './freshness'
import { chosenSources, readBuckets, readParts, sources, type IndexedSource } from './storage'
import { bucketOf, forSearch, normalize, parseQuery, type Query } from './terms'

export type { KnowledgeHit, KnowledgeSearchOptions, KnowledgeSource } from './contract'

/** Local catalogue only. Retrieve passages separately, with explicit source identifiers. */
export async function listKnowledgeSources(scope: string): Promise<KnowledgeSource[]> {
  return (await sources(scope)).map((index) => index.source)
}

type Candidate = { index: IndexedSource; ordinal: number; score: number }
type Posting = { index: IndexedSource; rows: Uint32Array }

async function postings(scope: string, items: IndexedSource[], query: Query, signal?: AbortSignal) {
  const keys = [...new Set([...query.terms.keys()].map(bucketOf))]
  const terms = new Map<string, Posting[]>()
  for (let i = 0; i < items.length; i += 6) {
    check(signal)
    await Promise.all(
      items.slice(i, i + 6).map(async (index) => {
        const buckets = await readBuckets(scope, index, keys)
        for (const bucket of buckets) {
          for (const token of query.terms.keys()) {
            const rows = bucket.get(token)
            if (!rows) continue
            if (!terms.has(token)) terms.set(token, [])
            terms.get(token)!.push({ index, rows })
          }
        }
      }),
    )
  }
  return terms
}

async function rank(scope: string, items: IndexedSource[], query: Query, signal?: AbortSignal) {
  const terms = await postings(scope, items, query, signal)
  check(signal)
  let count = 0,
    totalLength = 0
  const scores = new Map<IndexedSource, Map<number, number>>()
  const coverage = new Map<IndexedSource, Map<number, number>>()
  for (const index of items) {
    count += index.source.count
    totalLength += index.lengths.reduce((a, b) => a + b, 0)
    scores.set(index, new Map())
    coverage.set(index, new Map())
  }
  const average = totalLength / Math.max(count, 1) || 1
  let totalWeight = 0,
    processed = 0
  // BM25 over passages, with a modest bonus for matching several distinct query terms.
  for (const [term, weight] of query.terms) {
    const entries = terms.get(term)
    if (!entries) continue
    const frequency = entries.reduce((sum, e) => sum + e.rows.length, 0)
    const importance = weight * Math.log(1 + (count - frequency + 0.5) / (frequency + 0.5))
    totalWeight += weight
    for (const { index, rows } of entries) {
      const score = scores.get(index)!,
        covered = coverage.get(index)!
      for (const packed of rows) {
        const ordinal = packed >>> 8,
          tf = packed & 255
        const ratio = 0.25 + (0.75 * (index.lengths[ordinal] || 1)) / average
        const gain = (importance * tf * 2.2) / (tf + 1.2 * ratio)
        score.set(ordinal, (score.get(ordinal) || 0) + gain)
        covered.set(ordinal, (covered.get(ordinal) || 0) + weight)
      }
      processed += rows.length
      if (processed >= 40000) {
        processed = 0
        await pause(signal)
      }
    }
  }
  const result: Candidate[] = []
  for (const index of items) {
    const score = scores.get(index)!,
      covered = coverage.get(index)!
    if (!score.size && forSearch(index.source.title).includes(query.phrase)) score.set(0, 1)
    for (const [ordinal, value] of score) {
      result.push({
        index,
        ordinal,
        score: value * (1 + (covered.get(ordinal) || 0) / Math.max(totalWeight, 0.1)),
      })
    }
  }
  return result.sort(
    (a, b) => b.score - a.score || b.index.source.updated - a.index.source.updated || a.ordinal - b.ordinal,
  )
}

function asHit(index: IndexedSource, ordinal: number, part: Passage, score = 0): KnowledgeHit {
  return {
    ...part,
    id: hitId(index.source.id, ordinal, index.revision),
    source: index.source,
    ordinal,
    revision: index.revision,
    score,
  }
}

async function match(scope: string, candidates: Candidate[], query: Query, signal?: AbortSignal) {
  const groups = new Map<IndexedSource, Candidate[]>()
  for (const item of candidates) {
    if (!groups.has(item.index)) groups.set(item.index, [])
    groups.get(item.index)!.push(item)
  }
  const hits: KnowledgeHit[] = []
  const grouped = [...groups]
  for (let i = 0; i < grouped.length; i += 6) {
    check(signal)
    await Promise.all(
      grouped.slice(i, i + 6).map(async ([index, candidates]) => {
        const parts = await readParts(
          scope,
          index,
          candidates.map((c) => c.ordinal),
        )
        for (const { ordinal, score } of candidates) {
          const part = parts.get(ordinal)
          if (!part) continue
          const quote = forSearch(part.quote)
          const fields = [quote, forSearch(index.source.title), forSearch(part.label)]
          const includes = (term: string) => fields.some((field) => field.includes(term))
          if (query.omit.some(includes) || !query.must.every(includes)) continue
          const adjusted = score * (quote.includes(query.phrase) ? 1.6 : 1)
          hits.push(asHit(index, ordinal, part, adjusted))
        }
      }),
    )
  }
  return hits
}

function unique(hits: KnowledgeHit[], diverse: boolean): KnowledgeHit[] {
  const duplicates = new Set<string>(),
    seenSources = new Set<string>()
  const first: KnowledgeHit[] = [],
    rest: KnowledgeHit[] = []
  const sorted = hits.sort(
    (a, b) => b.score - a.score || b.source.updated - a.source.updated || a.id.localeCompare(b.id),
  )
  for (const hit of sorted) {
    const key = hit.source.id + '\u0000' + normalize(hit.quote)
    if (duplicates.has(key)) continue
    duplicates.add(key)
    if (!diverse || !seenSources.has(hit.source.id)) first.push(hit)
    else rest.push(hit)
    seenSources.add(hit.source.id)
  }
  return first.concat(rest)
}

/** No embeddings, model or network involved. Stale or missing originals are not searchable. */
export async function searchKnowledge(options: KnowledgeSearchOptions): Promise<KnowledgeHit[]> {
  const { scope, query: input, sourceIds, notes, signal, excludeHitId, diverse = false } = options
  if (!sourceIds?.length || !input?.trim()) return []
  const limit = Math.min(80, Math.max(0, Math.trunc(options.limit ?? 12)))
  const query = parseQuery(input)
  if (!limit || !query.phrase || !query.terms.size) return []
  check(signal)
  const indexes = await chosenSources(scope, sourceIds)
  const fresh = (await availability(scope, indexes, notes, signal)).filter((i) => i.status === 'ready')
  if (!fresh.length) return []
  const ranked = await rank(scope, fresh, query, signal)
  const allowed = ranked.filter(
    (c) => hitId(c.index.source.id, c.ordinal, c.index.revision) !== excludeHitId,
  )
  const pool: Candidate[] = []
  const secondary: Candidate[] = []
  const first = new Set<string>()
  for (const item of allowed) {
    const repeat = first.has(item.index.source.id)
    if (diverse && repeat) secondary.push(item)
    else pool.push(item)
    first.add(item.index.source.id)
  }
  const queue = pool.concat(secondary)
  const batch = Math.max(40, Math.min(200, limit * 5))
  let result: KnowledgeHit[] = []
  for (let at = 0; at < queue.length && result.length < limit; at += batch) {
    check(signal)
    const hits = await match(scope, queue.slice(at, at + batch), query, signal)
    result = unique([...result, ...hits], diverse)
  }
  check(signal)
  return result.slice(0, limit)
}

/** Local reader: pass a previously checked index. Never mixes revisions when sources are rebuilt. */
export async function readWindow(
  scope: string,
  index: IndexedSource,
  from: number,
  count: number,
): Promise<KnowledgeHit[]> {
  const start = Math.max(0, Math.trunc(from))
  const ordinals = Array.from({ length: Math.min(60, Math.max(count, 0)) }, (_, i) => start + i)
  const parts = await readParts(scope, index, ordinals)
  return ordinals.flatMap((ordinal) => {
    const part = parts.get(ordinal)
    return part ? [asHit(index, ordinal, part)] : []
  })
}
