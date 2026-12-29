import { createWork, flushStudioItem, listStudioItems, loadWork } from '../../library'
import { uid, type Collection, type Source } from '../../model'
import { sourceLabels } from '../citations'
import {
  batchAt,
  codeAt,
  fixed,
  included,
  isPrimary,
  limits,
  type Population,
  type Project,
  type RecordItem,
  type FileKind,
  type Link,
} from './model'

export interface Feed {
  id: string
  title: string
  label: string
  date: string
  strategy: string
  items?: Source[]
  raw?: { kind: FileKind; items: Source[]; total: number; skipped: number }
}
export type Update = (message: string) => void
const provenance = ['local', 'Crossref', 'OpenAlex', 'Europe PMC']
const fields = [
  'year',
  'publication',
  'publisher',
  'place',
  'volume',
  'issue',
  'pages',
  'doi',
  'url',
  'abstract',
] as const
export function cleanText(raw: unknown, max = 32000): string {
  if (
    typeof raw !== 'string' ||
    raw.length > max ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\p{Surrogate}]/u.test(raw)
  )
    throw new Error('文字过长、缺失或含不可导出的字符。请检查源文件。')
  return raw
}
/** Copy only explicitly named bibliographic fields. Keep original IDs, annotations,
 * reading locations, tags and any vendor-specific data out of exchange files. */
export function citation(raw: unknown, key: string): Source {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('缺少题录。')
  const s = raw as Source
  if (
    !Object.hasOwn(sourceLabels, s.type) ||
    typeof s.type !== 'string' ||
    !provenance.includes(s.provenance) ||
    !Array.isArray(s.authors) ||
    s.authors.length > 15000
  )
    throw new Error('题录来源、类型或作者列表有误。')
  const r: Source = {
    key,
    title: cleanText(s.title, 10000),
    type: s.type,
    provenance: s.provenance,
    authors: s.authors.map((a) => cleanText(a, 2000)),
  }
  for (const field of fields)
    if (s[field] !== undefined) r[field] = cleanText(s[field], field === 'abstract' ? 120000 : 10000)
  if (r.url) {
    try {
      const value = new URL(r.url)
      if (!['http:', 'https:'].includes(value.protocol) || value.username || value.password) delete r.url
    } catch {
      delete r.url
    }
  }
  if (s.flag === 'correction' || s.flag === 'withdrawn') r.flag = s.flag
  else if (s.flag !== undefined) throw new Error('更正或撤稿标记无法识别。')
  if (!r.title.trim() && !r.doi?.trim()) throw new Error('题录缺少题名和 DOI。')
  return r
}
export async function catalogues(scope: string, id: string) {
  return (await listStudioItems(scope)).filter((s) => s.kind === 'research' && s.id !== id)
}
export async function readFeed(scope: string, id: string, signal: AbortSignal) {
  signal.throwIfAborted()
  await flushStudioItem(id, scope)
  signal.throwIfAborted()
  const { content } = await loadWork(id, scope)
  signal.throwIfAborted()
  if (content.kind !== 'research') throw new Error('指定文献库已移除或类型已更改。')
  return content.sources
}
export function append(pool: Population, feeds: Feed[]) {
  if (pool.task) throw new Error('复核任务的题录范围已固定。')
  const records = pool.records.slice(),
    batches = pool.batches.slice()
  const known = new Set(
    records.flatMap((r) => (r.origin ? [JSON.stringify([r.origin.library, r.origin.key])] : [])),
  )
  let skipped = 0
  for (const feed of feeds) {
    const from = records.length,
      id = batchAt(batches.length)
    const label = feed.label.trim()
    if (!label) throw new Error('请给每个来源填写名称或代号。')
    const items = feed.items
    if (!items) throw new Error('来源尚未载入。')
    for (const [index, s] of items.entries()) {
      const local = JSON.stringify([feed.id, s.key])
      if (known.has(local)) {
        skipped++
        continue
      }
      known.add(local)
      if (records.length >= limits.records)
        throw new Error(`本轮最多 ${limits.records.toLocaleString()} 条题录，请按研究问题缩小范围。`)
      const code = codeAt(records.length)
      const pages = (s.readings ?? []).flatMap((link) =>
        link.documentId && Number.isSafeInteger(link.page) && link.page > 0
          ? [{ id: link.documentId, page: link.page }]
          : [],
      )
      try {
        records.push({
          code,
          batch: id,
          source: citation(s, code),
          origin: feed.raw ? undefined : { library: feed.id, key: s.key, pages },
          ordinal: feed.raw ? Number(s.key) : undefined,
        })
      } catch (e) {
        throw new Error(`${label} 第 ${index + 1} 条 · ${e instanceof Error ? e.message : '请检查题录。'}`)
      }
    }
    if (records.length === from) continue
    if (batches.length >= limits.batches) throw new Error('来源批次过多，请拆分项目。')
    batches.push({
      id,
      label: cleanText(label, limits.name),
      date: cleanText(feed.date, 30),
      strategy: cleanText(feed.strategy.trim(), limits.rule),
      raw: feed.raw ? { kind: feed.raw.kind, total: feed.raw.total, skipped: feed.raw.skipped } : undefined,
    })
  }
  if (records.length === pool.records.length)
    throw new Error('没有新增题录。同一文献库中已加入本项目的原条目会跳过。')
  const next = { ...pool, records, batches }
  if (new TextEncoder().encode(JSON.stringify(next)).length > limits.material)
    throw new Error('题录和摘要超过 25 MB，请减少选择的来源。')
  return { pool: next, skipped }
}
export async function studyLibrary(p: Project, scope: string, signal: AbortSignal, progress: Update) {
  if (p.pool.demo || !isPrimary(p)) throw new Error('演练或复核任务不另建纳入库。')
  const selected = included(p)
  if (!selected.length) throw new Error('当前没有已经明确纳入的报告。')
  const files = new Map(
    (await listStudioItems(scope)).filter((i) => i.kind === 'pdf').map((i) => [i.id, i.title]),
  )
  const groups = new Map<string, Link[]>()
  for (const row of selected) {
    const location = p.work.rows[row.code]?.pdf
    if (!location) continue
    const group = groups.get(location.id) ?? []
    group.push(location)
    groups.set(location.id, group)
  }
  // Open at most one PDF at a time, checking region offsets against the exact
  // file and current PDF/OCR layer. A stale position is never silently certified.
  const valid = new Set<Link>(),
    exact = new Set<Link>()
  let n = 0
  if (groups.size) {
    const { openArticle, recover } = await import('./original')
    const { readPage } = await import('../../reading/documents')
    for (const [id, entries] of groups) {
      signal.throwIfAborted()
      const title = files.get(id)
      if (!title) continue
      progress(`核对关联原件 ${++n} / ${groups.size}`)
      const reader = await openArticle(scope, { id, title, page: 1 }, signal).catch(() => undefined)
      signal.throwIfAborted()
      if (!reader) continue
      try {
        for (const link of entries) {
          if (link.stamp !== reader.stamp || link.page < 1 || link.page > reader.pdf.numPages) continue
          valid.add(link)
          if (!link.anchor || !reader.copy) continue
          try {
            const page = await readPage(reader, link.page, signal)
            if (await recover(reader, page, link)) exact.add(link)
          } catch {
            signal.throwIfAborted()
          }
        }
      } finally {
        await reader.close()
      }
    }
  }
  let missing = 0,
    linked = 0,
    anchors = 0,
    detached = 0
  const sources: Source[] = []
  for (const row of selected) {
    signal.throwIfAborted()
    const source = citation(row.source, 'sr-' + uid())
    const pdf = p.work.rows[row.code]?.pdf
    if (pdf) {
      if (valid.has(pdf)) {
        source.readings = [
          {
            documentId: pdf.id,
            page: pdf.page,
            title: files.get(pdf.id)!,
            anchors: pdf.anchor && exact.has(pdf) ? [pdf.anchor] : undefined,
          },
        ]
        linked++
        if (pdf.anchor) {
          if (exact.has(pdf)) anchors++
          else detached++
        }
      } else missing++
    }
    sources.push(source)
  }
  signal.throwIfAborted()
  const content: Collection = { kind: 'research', style: p.pool.style, sources }
  const created = await createWork(p.pool.name + ' · 纳入报告', content, scope)
  return { id: created.id, keys: sources.map((s) => s.key), linked, missing, anchors, detached }
}

export const canExpand = (p: Project) => isPrimary(p) && !fixed(p) && !p.pool.demo
export function candidatesFor(item: RecordItem) {
  return new Map((item.origin?.pages ?? []).map((r) => [r.id, r.page]))
}
