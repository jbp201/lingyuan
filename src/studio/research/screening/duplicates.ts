import { findDoi } from '../citations'
import { active, fixed, isPrimary, type Project, type RecordItem, type Row } from './model'

export type Cluster = {
  key: string
  items: RecordItem[]
  doi: boolean
  title: boolean
  different: boolean
  kept: boolean
}
const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
const doiOf = (r: RecordItem) => findDoi(r.source.doi ?? '').toLowerCase()
const keyOf = (ids: string[]) => ids.slice().sort().join('|')
export const roots = (p: Project) =>
  new Set(Object.values(p.work.rows).flatMap((row) => (row.duplicate ? [row.duplicate.keep] : [])))

type Bucket = { rows: RecordItem[]; doi: boolean }
// A decision changes the active subset, never the immutable citation snapshots.
// Index the original collection once, filtering only repeated keys for later votes.
const candidates = new WeakMap<RecordItem[], Bucket[]>()
function indexOf(rows: RecordItem[]) {
  const cached = candidates.get(rows)
  if (cached) return cached
  const byDoi = new Map<string, RecordItem[]>(),
    byTitle = new Map<string, RecordItem[]>()
  function put(index: Map<string, RecordItem[]>, key: string, row: RecordItem) {
    if (!key) return
    const values = index.get(key)
    if (values) values.push(row)
    else index.set(key, [row])
  }
  for (const row of rows) {
    put(byDoi, doiOf(row), row)
    const title = normalized(row.source.title)
    if (title.length >= 5 && Array.from(title.slice(0, 10)).length >= 5) put(byTitle, title, row)
  }
  const result: Bucket[] = []
  for (const index of [byDoi, byTitle])
    for (const items of index.values())
      if (items.length >= 2) result.push({ rows: items, doi: index === byDoi })
  candidates.set(rows, result)
  return result
}
/** Index exact keys separately. A shared title with B and a shared DOI with C
 * must never silently merge B and C. One group can be resolved in several passes. */
export function clusters(p: Project) {
  const kept = new Set(p.work.distinct.map(keyOf))
  const result = new Map<string, Cluster>()
  for (const candidate of indexOf(p.pool.records)) {
    const rows = candidate.rows.filter((r) => !p.work.rows[r.code]?.duplicate)
    if (rows.length < 2) continue
    const key = keyOf(rows.map((r) => r.code))
    const hit = result.get(key)
    if (hit) {
      hit.title = true
      continue
    }
    const different = [
      rows.map(doiOf),
      rows.map((r) => r.source.year),
      rows.map((r) => normalized(r.source.title)),
    ].some((values) => new Set(values.filter(Boolean)).size > 1)
    result.set(key, {
      key,
      items: rows,
      doi: candidate.doi,
      title: !candidate.doi,
      different,
      kept: kept.has(key),
    })
  }
  return [...result.values()]
}
export function checkDuplicates(work: Project['work'], ids: Set<string>) {
  for (const [id, row] of Object.entries(work.rows)) {
    const target = row.duplicate?.keep
    if (target && (!ids.has(target) || id === target || work.rows[target]?.duplicate))
      throw new Error('重复项必须指向本项目保留的另一条独立记录。')
  }
}
function allowed(p: Project) {
  if (!isPrimary(p) || fixed(p)) throw new Error('独立复核范围已固定，请先检查已载入的复核轮次。')
}
export function markCopies(p: Project, codes: string[], keep: string) {
  allowed(p)
  const rows = { ...p.work.rows }
  const ids = new Set(active(p).map((i) => i.code))
  if (!ids.has(keep) || !codes.length || codes.some((id) => id === keep || !ids.has(id)))
    throw new Error('请选择保留项和对应的重复记录。')
  const parents = roots(p)
  const at = Date.now()
  for (const id of codes) {
    if (parents.has(id)) throw new Error(id + ' 下已有重复记录。请先恢复这些记录，再重新指定保留项。')
    rows[id] = { ...rows[id], duplicate: { keep, at } }
  }
  return { ...p, work: { ...p.work, rows } }
}
export function restoreCopy(p: Project, id: string) {
  allowed(p)
  const row: Row = p.work.rows[id]
  if (!row?.duplicate) return p
  return { ...p, work: { ...p.work, rows: { ...p.work.rows, [id]: { ...row, duplicate: undefined } } } }
}
export function acknowledge(p: Project, g: Cluster) {
  allowed(p)
  const distinct = p.work.distinct.filter((ids) => keyOf(ids) !== g.key)
  if (!g.kept) distinct.push(g.items.map((r) => r.code))
  return { ...p, work: { ...p.work, distinct } }
}
