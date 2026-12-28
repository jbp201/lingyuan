import { type SourceType, type Source } from '../model'
import { findDoi } from './citations'
import { authorName, jsonRecords, referenceKey, tagText, zoteroItem } from './zotero'

const toType: Record<SourceType, string> = {
  journal: 'article-journal',
  book: 'book',
  conference: 'paper-conference',
  thesis: 'thesis',
  online: 'webpage',
  other: 'document',
}
const fromType = new Map(Object.entries(toType).map(([key, value]) => [value, key as SourceType]))
const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
const asText = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''

function person(raw: unknown): string {
  const item = record(raw)
  const family = asText(item.family)
  const given = asText(item.given)
  if (item.literal) return asText(item.literal)
  return authorName(family, given)
}

export function readCsl(text: string): Source[] {
  const input: unknown = JSON.parse(text)
  const rows = jsonRecords(input)
  if (rows.length > 3000) throw new Error('一次最多导入 3000 条题录。')
  const sources: Source[] = []
  for (const raw of rows) {
    const item = zoteroItem(raw)
    if (item) {
      sources.push(item)
      continue
    }
    const r = record(raw)
    if (!r.type || (!asText(r.title) && !asText(r.DOI))) continue
    const issued = record(r.issued)
    const parts = issued['date-parts']
    const year =
      Array.isArray(parts) && Array.isArray(parts[0])
        ? asText(parts[0][0])
        : (asText(issued.raw || issued.literal || r.issued).match(/\d{4}/)?.[0] ?? '')
    sources.push({
      key: referenceKey(r['citation-key'] || r.id),
      title: asText(r.title),
      type: fromType.get(asText(r.type)) ?? 'other',
      authors: Array.isArray(r.author) ? r.author.map(person).filter(Boolean) : [],
      year,
      publication: asText(r['container-title']),
      publisher: asText(r.publisher),
      volume: asText(r.volume),
      issue: asText(r.issue),
      pages: asText(r.page),
      place: asText(r['publisher-place']),
      doi: findDoi(asText(r.DOI) || asText(r.URL)),
      url: asText(r.URL),
      abstract: asText(r.abstract),
      tags: tagText(r.keyword),
      notes: asText(r.note),
      provenance: 'local',
    })
  }
  if (!sources.length) throw new Error('没有找到 CSL JSON 或 Zotero 题录，请检查导出格式。')
  return sources
}

export function asCsl(rows: Source[]) {
  return JSON.stringify(
    rows.map((s) => ({
      id: s.key,
      type: toType[s.type],
      title: s.title || undefined,
      author: s.authors.map((name) => {
        const comma = name.indexOf(',')
        const institutional =
          /\b(?:university|organization|institute|committee|association|group|laboratory|consortium|team)\b|大学|协会|研究所|实验室/i.test(
            name,
          )
        return comma > 0 && !institutional
          ? { family: name.slice(0, comma).trim(), given: name.slice(comma + 1).trim() }
          : { literal: name }
      }),
      issued: s.year && /^\d{4}$/.test(s.year) ? { 'date-parts': [[Number(s.year)]] } : undefined,
      'container-title': s.publication || undefined,
      volume: s.volume || undefined,
      issue: s.issue || undefined,
      page: s.pages || undefined,
      publisher: s.publisher || undefined,
      'publisher-place': s.place || undefined,
      DOI: s.doi || undefined,
      URL: s.url || undefined,
      keyword: s.tags || undefined,
      abstract: s.abstract || undefined,
      note: s.notes || undefined,
    })),
    null,
    2,
  )
}
