import type { ToolContext } from '../engine'
import { crossrefSource } from '../studio/research/catalog'
import { canonicalDoi } from './doi'
import { previewTitle, publication } from './record'
import { maxBatchRows, type IndexRow, type PaperBatch } from './model'

/** Called on the local tool's actual response before its model/audit text
 * is clipped. Capture only the fields the keyword lookup requested. */
export function captureSearch(
  raw: unknown,
  context: Pick<ToolContext, 'runId' | 'callId' | 'round'>,
): PaperBatch | undefined {
  if (!Array.isArray(raw)) return
  const rows: IndexRow[] = []
  const titleOnly: string[] = []
  for (const item of raw.slice(0, maxBatchRows)) {
    if (!item || typeof item !== 'object') continue
    const doi = canonicalDoi(item.DOI)
    if (!doi) {
      const title = previewTitle(Array.isArray(item.title) ? item.title[0] : item.title)
      if (title) titleOnly.push(title)
      continue
    }
    const author = Array.isArray(item.author) ? item.author : []
    const tooMany = author.length > 160
    const parsed = crossrefSource({
      DOI: doi,
      title: item.title,
      author: tooMany ? [] : author,
      issued: item.issued,
      'container-title': item['container-title'],
      type: item.type,
      volume: item.volume,
      issue: item.issue,
      page: item.page,
      publisher: item.publisher,
    })
    const record = publication(parsed)
    if (!record || record.doi !== doi) {
      rows.push({ doi })
      continue
    }
    // Keep the title visible, without presenting a partial author list as complete.
    if (record.authors.length !== author.length) record.authors = []
    rows.push({ doi, record, limited: tooMany ? true : undefined })
  }
  if (!rows.length && !titleOnly.length) return
  return {
    source: 'crossref-search-v1',
    runId: context.runId,
    callId: context.callId,
    round: context.round,
    at: Date.now(),
    rows,
    titleOnly: titleOnly.length ? titleOnly : undefined,
  }
}
