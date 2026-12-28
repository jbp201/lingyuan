import type { Source } from '../model'
import type { StudioProps } from '../contract'
import { findDoi, mergeSources } from './citations'
import { newSource, sourceKind } from './exchange'

export interface SearchQuery {
  terms: string
  author?: string
  year?: string
  provider?: 'all' | 'crossref' | 'europe' | 'openalex'
}

type Read = NonNullable<StudioProps['readPublic']>
type Fields = Record<string, unknown>
const object = (x: unknown): Fields =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Fields) : {}
const array = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

function plain(value: unknown): string {
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return plain(value[0])
  if (typeof value !== 'string') return ''
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|#160);/g, ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function author(value: unknown) {
  const who = object(value)
  const family = plain(who.family ?? who.lastName)
  const given = plain(who.given ?? who.firstName)
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(family + given)) return family + given
  return [family, given].filter(Boolean).join(', ') || plain(who.name ?? who.fullName)
}

function flag(text: string): Source['flag'] {
  if (/\b(retract(ed|ion)?|withdraw(n|al))\b|撤稿/i.test(text)) return 'withdrawn'
  if (/\b(corrigendum|erratum|correction)\b|更正/i.test(text)) return 'correction'
  return undefined
}

export function crossrefSource(raw: unknown): Source | null {
  const hit = object(raw)
  const title = plain(hit.title)
  const doi = findDoi(plain(hit.DOI))
  if (!title || !doi) return null
  const date = object(hit['published-print'] ?? hit.published ?? hit.issued)
  const notices = array(hit['update-to'])
    .map((u) => plain(object(u).type))
    .join(' ')
  return {
    ...newSource(),
    title,
    doi,
    authors: array(hit.author).map(author).filter(Boolean),
    type: sourceKind(plain(hit.type)),
    year: plain(array(array(date['date-parts'])[0])[0]),
    volume: plain(hit.volume),
    issue: plain(hit.issue),
    pages: plain(hit.page ?? hit['article-number']),
    publication: plain(hit['container-title']),
    publisher: plain(hit.publisher),
    place: plain(hit['publisher-location']),
    url: plain(hit.URL),
    abstract: plain(hit.abstract),
    provenance: 'Crossref',
    flag: flag(
      notices + ' ' + (/^(retract|withdraw|correction|erratum|corrigendum)/i.test(title) ? title : ''),
    ),
  }
}

export function europeSource(raw: unknown): Source | null {
  const hit = object(raw)
  const title = plain(hit.title)
  const doi = findDoi(plain(hit.doi))
  const source = plain(hit.source)
  const id = plain(hit.id)
  if (!title || (!doi && (!id || !source))) return null
  const info = object(hit.journalInfo)
  const authors = array(object(hit.authorList).author).map(author).filter(Boolean)
  return {
    ...newSource(),
    title,
    doi,
    authors: authors.length ? authors : plain(hit.authorString).split(/,\s*/).filter(Boolean),
    type: hit.journalInfo ? 'journal' : sourceKind(plain(hit.pubType)),
    year: plain(hit.pubYear),
    publication: plain(object(info.journal).title ?? hit.journalTitle),
    volume: plain(info.volume),
    issue: plain(info.issue),
    pages: plain(hit.pageInfo),
    abstract: plain(hit.abstractText),
    provenance: 'Europe PMC',
    url:
      source && id
        ? 'https://europepmc.org/article/' + encodeURIComponent(source) + '/' + encodeURIComponent(id)
        : undefined,
    flag: flag(plain(hit.pubType) + ' ' + array(object(hit.pubTypeList).pubType).join(' ')),
  }
}

export function openAlexSource(raw: unknown): Source | null {
  const hit = object(raw)
  const title = plain(hit.title)
  const doi = findDoi(plain(hit.doi))
  const page = plain(hit.id)
  if (!title || (!doi && !/^https:\/\/openalex\.org\/W\d+$/i.test(page))) return null
  const info = object(hit.biblio)
  const location = object(hit.primary_location)
  const venue = object(location.source)
  const authors = array(hit.authorships)
    .map((entry) => {
      const signature = object(entry)
      const original = plain(signature.raw_author_name)
      return original || plain(object(signature.author).display_name)
    })
    .filter(Boolean)
  const first = plain(info.first_page),
    last = plain(info.last_page)
  const kind = plain(hit.type)
  return {
    ...newSource(),
    title,
    doi,
    url: page,
    authors,
    provenance: 'OpenAlex',
    type: kind === 'article' && venue.type !== 'journal' ? 'other' : sourceKind(kind),
    year: plain(hit.publication_year),
    publication: plain(venue.display_name),
    volume: plain(info.volume),
    issue: plain(info.issue),
    pages: first && last && first !== last ? first + '–' + last : first || last,
    flag: hit.is_retracted === true ? 'withdrawn' : undefined,
  }
}

export function catalogUrls(query: SearchQuery) {
  const doi = findDoi(query.terms)
  const cross = new URL('https://api.crossref.org/works')
  const eu = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search')
  if (doi) cross.pathname += '/' + encodeURIComponent(doi)
  else {
    cross.searchParams.set('rows', '12')
    if (query.terms.trim()) cross.searchParams.set('query.bibliographic', query.terms.trim())
    if (query.author?.trim()) cross.searchParams.set('query.author', query.author.trim())
    if (query.year)
      cross.searchParams.set(
        'filter',
        'from-pub-date:' + query.year + '-01-01,until-pub-date:' + query.year + '-12-31',
      )
  }
  const european = doi
    ? 'DOI:"' + doi.replace(/"/g, '') + '"'
    : [
        query.terms.trim(),
        query.author?.trim() && 'AUTH:"' + query.author.trim().replaceAll('"', '') + '"',
        query.year && 'PUB_YEAR:' + query.year,
      ]
        .filter(Boolean)
        .join(' AND ')
  eu.searchParams.set('query', european)
  eu.searchParams.set('format', 'json')
  eu.searchParams.set('resultType', 'core')
  eu.searchParams.set('pageSize', '12')
  const oa = new URL('https://api.openalex.org/works')
  if (doi) oa.searchParams.set('filter', 'doi:https://doi.org/' + doi)
  else {
    oa.searchParams.set('search', query.terms.trim() || query.author?.trim() || '')
    if (query.year) oa.searchParams.set('filter', 'publication_year:' + query.year)
  }
  oa.searchParams.set(
    'select',
    'id,doi,title,publication_year,primary_location,biblio,authorships,is_retracted,type,language',
  )
  oa.searchParams.set('per-page', '12')
  return { crossref: cross.toString(), europe: eu.toString(), openalex: oa.toString() }
}

const readNetwork: Read = async (url, signal) => {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok)
    throw new Error(response.status === 429 ? '检索频率过高，请稍后重试。' : '服务返回 ' + response.status)
  return response.text()
}

const nextRequest = new Map<string, number>()
async function lookup(
  provider: 'crossref' | 'europe' | 'openalex',
  url: string,
  read: Read,
  external: AbortSignal,
): Promise<Source[]> {
  const now = Date.now()
  const ready = Math.max(now, nextRequest.get(provider) ?? 0)
  nextRequest.set(provider, ready + 1050)
  if (ready > now) await new Promise<void>((resolve) => setTimeout(resolve, ready - now))
  external.throwIfAborted()
  const abort = new AbortController()
  const cancel = () => abort.abort()
  external.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 14500)
  try {
    const raw = JSON.parse(await read(url, abort.signal))
    abort.signal.throwIfAborted()
    if (provider === 'crossref') {
      const message = object(raw.message)
      return (Array.isArray(message.items) ? message.items : [message])
        .map(crossrefSource)
        .filter((x): x is Source => Boolean(x))
    }
    if (provider === 'openalex')
      return array(raw.results)
        .map(openAlexSource)
        .filter((x): x is Source => Boolean(x))
    return array(object(raw.resultList).result)
      .map(europeSource)
      .filter((x): x is Source => Boolean(x))
  } finally {
    clearTimeout(timer)
    external.removeEventListener('abort', cancel)
  }
}

export async function searchCatalog(
  query: SearchQuery,
  signal: AbortSignal,
  read: Read = readNetwork,
): Promise<{ items: Source[]; issues: string[] }> {
  if (!query.terms.trim() && !query.author?.trim()) throw new Error('请输入题名、关键词、作者或 DOI。')
  if (query.year && !/^\d{4}$/.test(query.year)) throw new Error('年份需要 4 位数字。')
  const urls = catalogUrls(query)
  const selected = (['crossref', 'openalex', 'europe'] as const).filter(
    (kind) => !query.provider || query.provider === 'all' || query.provider === kind,
  )
  const results = await Promise.allSettled(selected.map((key) => lookup(key, urls[key], read, signal)))
  signal.throwIfAborted()
  const items: Source[] = []
  const issues: string[] = []
  const doi = findDoi(query.terms).toLowerCase()
  results.forEach((reply, i) => {
    if (reply.status === 'fulfilled') {
      const authorTerm = query.author?.trim().toLowerCase()
      items.push(
        ...reply.value.filter((entry) => {
          if (doi) return entry.doi?.toLowerCase() === doi
          if (selected[i] === 'openalex' && authorTerm)
            return entry.authors.some((a) => a.toLowerCase().includes(authorTerm))
          return true
        }),
      )
    } else {
      const message = reply.reason instanceof Error ? reply.reason.message : ''
      const source =
        selected[i] === 'crossref' ? 'Crossref' : selected[i] === 'openalex' ? 'OpenAlex' : 'Europe PMC'
      issues.push(source + (/429|频率/.test(message) ? ' 请求过多，请稍候再查。' : ' 暂时无法访问。'))
    }
  })
  return { items: mergeSources([], items).items, issues }
}
