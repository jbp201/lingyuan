import type { Source } from '../studio/model'
import { canonicalDoi } from './doi'
import { maxRecordSize, type Publication } from './model'

const types = new Set(['journal', 'book', 'conference', 'thesis', 'online', 'other'])
function clean(value: unknown) {
  return typeof value === 'string'
    ? value
        .replace(/[\p{Cc}\p{Cf}\p{Cs}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
}

/** Give the bibliographic writers a fresh, strictly whitelisted value.
 * In particular, never forward arbitrary URLs, abstracts, notes or attachment metadata. */
export function publication(value: unknown): Publication | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Partial<Source>
  const doi = canonicalDoi(raw.doi)
  const title = clean(raw.title)
  if (!doi || !title || title.length > 2300 || !Array.isArray(raw.authors) || raw.authors.length > 160)
    return
  const authors = raw.authors.map(clean)
  if (authors.some((a) => !a || a.length > 315)) return
  const record: Publication = {
    doi,
    title,
    authors,
    type: raw.type && types.has(raw.type) ? raw.type : 'other',
    year: /^[1-9]\d{3}$/.test(clean(raw.year)) ? clean(raw.year) : undefined,
    flag: raw.flag === 'withdrawn' || raw.flag === 'correction' ? raw.flag : undefined,
  }
  for (const key of ['publication', 'volume', 'issue', 'pages', 'publisher', 'place'] as const) {
    const field = clean(raw[key])
    if (field && field.length <= 620) record[key] = field
  }
  return JSON.stringify(record).length <= maxRecordSize ? record : undefined
}

export const ready = (r?: Publication): r is Publication & { year: string } =>
  !!(r?.title && r.authors.length && r.year && r.doi)

const simple = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/[.。]+$/, '')
export function changed(a: string | undefined, b: string | undefined) {
  return !!(a && b && simple(a) !== simple(b))
}
export function disagree(a: Publication, b: Publication) {
  return (
    a.doi !== b.doi ||
    changed(a.title, b.title) ||
    changed(a.year, b.year) ||
    changed(a.authors.join(' '), b.authors.join(' ')) ||
    changed(a.publication, b.publication) ||
    changed(a.volume, b.volume) ||
    changed(a.issue, b.issue) ||
    changed(a.pages, b.pages) ||
    changed(a.publisher, b.publisher) ||
    (a.type !== 'other' && b.type !== 'other' && a.type !== b.type)
  )
}
export function flagLabel(record: Publication) {
  return record.flag === 'withdrawn'
    ? '可能涉及撤回或撤稿'
    : record.flag === 'correction'
      ? '可能涉及更正'
      : ''
}

/** A result with no usable DOI can be checked manually by title alone. */
export function previewTitle(value: unknown) {
  const title = clean(value)
    .replace(/<[^>]*>/g, ' ')
    .trim()
  return title.length > 260 ? title.slice(0, 259) + '…' : title
}
