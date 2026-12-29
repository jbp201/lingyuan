import { canonicalDoi } from './doi'
import { object, rows, str } from '../engine/common'

const base = 'https://api.crossref.org/works'
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const keyOf = (row: Record<string, unknown>) =>
  Array.isArray(row.title) ? normalize(str(row.title[0])) : ''

export function crossrefQuery(query: string, requested: unknown, prompt: string, details: boolean) {
  const value = query.trim()
  if (!value) throw Error('请先填写检索词。')
  const doi = canonicalDoi(value)
  if (doi || requested === 'doi') {
    if (!doi) throw Error('请仅提供一条完整 DOI，例如以 10. 开头的独立编号。')
    return {
      type: 'doi' as const,
      term: doi,
      caption: '检索指定 DOI',
      url: base + '/' + encodeURIComponent(doi),
    }
  }
  const quoted = value.match(/^[《「“"](.+)[》」”"]$/u)?.[1]
  const term = quoted || value
  const literal =
    prompt.includes(term) &&
    (/按(?:完整)?(?:题名|标题)|论文题目|paper title|exact title/i.test(prompt) ||
      (term.length > 36 &&
        term.split(/\s+/).length >= 7 &&
        !/\b(?:AND|OR|NOT|(?:19|20)\d\d)\b|[;；]/.test(term)))
  const title = requested === 'title' || (requested !== 'keywords' && (!!quoted || literal))
  const select =
    'title,author,DOI,issued,container-title' + (details ? ',type,volume,issue,page,publisher' : '')
  const url =
    base +
    '?rows=8&select=' +
    select +
    (title ? '&query.title=' : '&query.bibliographic=') +
    encodeURIComponent(term)
  return {
    type: title ? ('title' as const) : ('keywords' as const),
    term,
    caption: title ? '按题名检索文献' : '检索公开文献',
    url,
  }
}

export function crossrefResults(query: ReturnType<typeof crossrefQuery>, raw: unknown) {
  const response = object(raw)
  if (response.status && response.status !== 'ok') throw Error('公开索引没有返回可用题录。')
  const message = object(response.message)
  if (query.type === 'doi') {
    if (canonicalDoi(message.DOI) !== query.term) throw Error('登记记录的 DOI 与查询目标不符，未采用。')
    return [message]
  }
  if (!Array.isArray(message.items)) throw Error('索引响应里没有可用记录列表。')
  const exact = normalize(query.term)
  // Prefer a literal title to recommendations and commentaries. The registry's
  // order still applies to everything else; a hit is not proof of a claim.
  return rows(message.items)
    .sort((a, b) => Number(keyOf(b) === exact) - Number(keyOf(a) === exact))
    .slice(0, 8)
}

export function modelRecords(items: Record<string, unknown>[]) {
  return items.map((row) => ({
    title: Array.isArray(row.title) ? str(row.title[0]) : '',
    authors: rows(row.author)
      .slice(0, 8)
      .map((person) => str(person.family) || str(person.name)),
    journal: Array.isArray(row['container-title']) ? str(row['container-title'][0]) : '',
    doi: canonicalDoi(row.DOI) || undefined,
    year: (object(row.issued)['date-parts'] as unknown[][] | undefined)?.[0]?.[0],
  }))
}
