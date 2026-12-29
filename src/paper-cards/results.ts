import type { AuditEntry } from '../engine'
import type { ChatEntry } from '../core/types'
import { canonicalDoi, mentions } from './doi'
import { maxBatchRows, maxMessageSize, type PaperBatch, type PaperRow, type Publication } from './model'
import { changed, disagree, previewTitle, publication, ready } from './record'

function successful(batch: PaperBatch, run: string, steps: AuditEntry[] | undefined) {
  if (
    !batch ||
    batch.source !== 'crossref-search-v1' ||
    batch.runId !== run ||
    !batch.callId ||
    !Number.isInteger(batch.round) ||
    !Number.isFinite(batch.at) ||
    !Array.isArray(batch.rows)
  )
    return false
  return (
    steps?.some(
      (s) =>
        s.id === batch.callId &&
        s.round === batch.round &&
        s.name === 'find_papers' &&
        s.risk === 'external' &&
        s.status === 'success' &&
        s.decision === 'allowed' &&
        !s.fromText &&
        !s.interrupted,
    ) === true
  )
}

/** Keep pending captures in the invocation closure. An interrupted request
 * may have received an HTTP response but must not publish a trusted row. */
export function paperRecorder(run: string) {
  const pending: PaperBatch[] = []
  let size = 0
  return {
    capture(batch: PaperBatch) {
      if (batch.runId !== run || pending.length >= 42 || pending.some((b) => b.callId === batch.callId))
        return
      const rows = batch.rows.slice(0, maxBatchRows).map((row) => {
        const used = JSON.stringify(row).length
        if (size + used > maxMessageSize) return { doi: row.doi, limited: true as const }
        size += used
        return row
      })
      const titleOnly = batch.titleOnly?.filter((title) => {
        if (size + title.length > maxMessageSize) return false
        size += title.length
        return true
      })
      pending.push({ ...batch, rows, titleOnly })
    },
    completed(steps?: AuditEntry[]) {
      const saved = pending.filter((batch) => successful(batch, run, steps))
      return saved.length ? saved : undefined
    },
  }
}

export function indexed(row: PaperRow): Publication | undefined {
  return (
    row.hits.find((h) => !h.row.limited && ready(h.row.record))?.row.record ??
    row.hits.find((h) => h.row.record)?.row.record
  )
}
export function conflicting(row: PaperRow) {
  const first = indexed(row)
  return !!first && row.hits.some((h) => h.row.record && disagree(first, h.row.record))
}
export function differentHint(row: PaperRow) {
  const found = row.accepted?.record ?? indexed(row)
  return (
    changed(found?.title, row.mention?.title) ||
    changed(found?.year, row.mention?.year) ||
    changed(found?.authors.join('、'), row.mention?.authors) ||
    changed(found?.publication, row.mention?.publication)
  )
}
export function usable(row: PaperRow): Publication | undefined {
  if (row.accepted) return row.accepted.record
  if (conflicting(row)) return
  return row.hits.find((h) => !h.row.limited && ready(h.row.record))?.row.record
}
export function statusOf(row: PaperRow) {
  if (row.accepted) return '已采用核对结果'
  if (!row.hits.length) return '回答提到，待核对'
  if (conflicting(row)) return '检索记录不同，待核对'
  if (!usable(row))
    return row.hits.some((h) => h.row.limited) ? '检索记录过长，待核对' : '检索字段不全，待核对'
  return '检索命中'
}
export function paperRows(entry: ChatEntry) {
  const byDoi = new Map<string, PaperRow>()
  const missing: { title: string; round: number }[] = []
  const get = (doi: string) => {
    const row: PaperRow = byDoi.get(doi) ?? { doi, hits: [] }
    byDoi.set(doi, row)
    return row
  }
  let limited = false
  if (entry.role === 'assistant' && !entry.origin && !entry.windowTask && !entry.sentBy) {
    const batches = Array.isArray(entry.paperHits) ? entry.paperHits.slice(0, 42) : []
    for (const batch of batches) {
      if (!successful(batch, entry.id, entry.steps)) continue
      if (Array.isArray(batch.titleOnly)) {
        for (const title of batch.titleOnly.slice(0, maxBatchRows).map(previewTitle)) {
          if (title) missing.push({ title, round: batch.round })
        }
      }
      for (const hit of batch.rows.slice(0, maxBatchRows)) {
        const doi = canonicalDoi(hit?.doi)
        if (!doi) continue
        const record = publication(hit.record)
        get(doi).hits.push({
          round: batch.round,
          at: batch.at,
          row: { doi, record: record?.doi === doi ? record : undefined, limited: hit.limited },
        })
      }
    }
    const found = mentions(entry.text)
    limited = found.limited
    for (const hint of found.items.values()) get(hint.doi).mention = hint
    for (const stored of Array.isArray(entry.paperChecks) ? entry.paperChecks : []) {
      if (
        !stored ||
        stored.source !== 'crossref-doi-v1' ||
        stored.runId !== entry.id ||
        !Number.isFinite(stored.at)
      )
        continue
      const record = publication(stored.record)
      if (!ready(record)) continue
      const row = byDoi.get(record.doi)
      if (row) row.accepted = { ...stored, record }
    }
  }
  const rows = [...byDoi.values()]
  const hits = rows.filter((r) => r.hits.length).length
  const pending = rows.filter((r) => !usable(r)).length
  const count = rows.reduce((n, row) => n + row.hits.length + (row.mention?.count || 0), 0)
  return { rows, hits, pending, missing, limited, duplicates: count - rows.length }
}
