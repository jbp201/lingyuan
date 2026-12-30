import type { CitationStyle, Source, SourceType } from '../model'

export const sourceLabels: Record<SourceType, string> = {
  journal: '期刊论文',
  book: '图书',
  conference: '会议论文',
  thesis: '学位论文',
  online: '网页',
  other: '其他',
}
export const citeLabels: Record<CitationStyle, string> = {
  gb: 'GB/T 7714 顺序编码',
  apa: 'APA 作者年份',
  ieee: 'IEEE',
}

export function findDoi(text: string): string {
  const match = text.match(/10\.\d{4,9}\/[^\s<>"{}，。；、】]+/i)
  if (!match) return ''
  let doi = match[0].replace(/[.,;:\]]+$/g, '')
  while (doi.endsWith(')') && doi.split(')').length > doi.split('(').length) doi = doi.slice(0, -1)
  return doi
}

export function sourceUrl(item: Source): string | undefined {
  if (item.doi && findDoi(item.doi)) {
    return 'https://doi.org/' + findDoi(item.doi).split('/').map(encodeURIComponent).join('/')
  }
  if (item.url && /^https?:\/\//i.test(item.url)) return item.url
  return undefined
}

/** Citation snapshots exclude private annotations, uncited readings, tags and abstracts. */
export function publicSource(item: Source): Source {
  const {
    key,
    type,
    title,
    authors,
    year,
    publication,
    publisher,
    place,
    volume,
    issue,
    pages,
    doi,
    url,
    flag,
    provenance,
  } = item
  return {
    key,
    type,
    title,
    authors: [...authors],
    year,
    publication,
    publisher,
    place,
    volume,
    issue,
    pages,
    doi,
    url,
    flag,
    provenance,
  }
}

/** Reserve unresolved and quoted keys as well as attached records. Adding
 * a citation must never silently bind an unrelated marker elsewhere. */
export function allocateCitationKey(raw: string, taken: Set<string>) {
  const base = raw.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 128) || 'ref'
  let key = base
  for (let i = 2; taken.has(key); i++) key = base + '-' + i
  taken.add(key)
  return key
}
export function reservedKeys(text: string, sources: Source[]) {
  const used = new Set(sources.map((v) => v.key))
  for (const mark of text.matchAll(/\[@([\w:.-]+)/g)) used.add(mark[1])
  return used
}

const compact = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')

export function mergeSources(current: Source[], additions: Source[]): { items: Source[]; skipped: number } {
  const items = current.slice()
  const keys = new Set(items.map((item) => item.key))
  const dois = new Map<string, number>()
  const titles = new Map<string, number>()
  const index = (entry: Source, at: number) => {
    if (entry.doi) dois.set(entry.doi.toLowerCase(), at)
    if (entry.title && entry.year) titles.set(compact(entry.title) + entry.year, at)
  }
  items.forEach(index)
  let skipped = 0
  for (const entry of additions) {
    const byTitle = entry.title && entry.year ? titles.get(compact(entry.title) + entry.year) : undefined
    // Same-title publications in the same year can have different authors. When identifiers
    // are unavailable, retain versions with distinct first authors for manual screening.
    const other = byTitle !== undefined ? items[byTitle] : undefined
    const authorsAgree =
      other &&
      !!entry.authors[0] &&
      !!other.authors[0] &&
      compact(entry.authors[0]) === compact(other.authors[0])
    const match =
      (entry.doi ? dois.get(entry.doi.toLowerCase()) : undefined) ??
      (byTitle !== undefined && authorsAgree && !(entry.doi && items[byTitle].doi) ? byTitle : undefined)
    if (match !== undefined) {
      const old = items[match]
      if (old.provenance === 'local' && entry.provenance !== 'local' && !old.title) {
        items[match] = { ...entry, key: old.key, notes: old.notes, tags: old.tags, readings: old.readings }
        index(items[match], match)
      }
      // An overlapping catalog may be the only one carrying a withdrawal notice.
      if (entry.flag && (!items[match].flag || entry.flag === 'withdrawn')) {
        items[match] = { ...items[match], flag: entry.flag }
      }
      skipped++
      continue
    }
    const base = entry.key.replace(/[^a-zA-Z0-9_\-.:]/g, '') || 'ref'
    let key = base
    let counter = 2
    while (keys.has(key)) key = base + '-' + counter++
    keys.add(key)
    const next = { ...entry, key }
    index(next, items.length)
    items.push(next)
  }
  return { items, skipped }
}

function western(author: string): { last: string; initials: string } | null {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(author)) return null
  if (/\b(university|inc\.?|association|committee|institute|organization|consortium|group)\b/i.test(author))
    return null
  const [left, right] = author.split(',').map((part) => part.trim())
  const words = left.split(/\s+/g)
  if (!right && words.length < 2) return null
  const last = right ? left : words.pop() || left
  const given = right || words.join(' ')
  const initials =
    given
      .match(/\p{L}+/gu)
      ?.map((word) => word[0].toUpperCase() + '.')
      .join(' ') || ''
  return { last, initials }
}

function authorLabel(name: string, style: CitationStyle) {
  const parts = western(name)
  if (!parts) return name
  if (style === 'gb') return parts.last.toUpperCase() + ' ' + parts.initials.replaceAll('.', '')
  return style === 'ieee' ? parts.initials + ' ' + parts.last : parts.last + ', ' + parts.initials
}

function join(items: Array<string | undefined>, separator: string) {
  return items.filter((item) => item?.trim()).join(separator)
}

function sentence(text: string): string {
  return !text || /[.!?。？！]$/.test(text) ? text : text + '.'
}

function names(item: Source, style: CitationStyle) {
  const listed = item.authors.map((name) => authorLabel(name, style))
  if (style === 'gb' && listed.length > 3) {
    return listed.slice(0, 3).join(', ') + (/\p{Script=Han}/u.test(listed.join('')) ? ', 等' : ', et al')
  }
  if (style === 'apa' && listed.length > 20) return listed.slice(0, 19).join(', ') + ', … ' + listed.at(-1)
  if (style === 'ieee' && listed.length > 6) return listed[0] + ' et al.'
  if (style === 'gb' || listed.length < 2) return listed.join(', ')
  const last = listed.pop()
  return (
    listed.join(', ') +
    (listed.length > 1 || style === 'apa' ? ',' : '') +
    (style === 'apa' ? ' & ' : ' and ') +
    last
  )
}

const recordTypes: Record<SourceType, string> = {
  journal: 'J',
  book: 'M',
  conference: 'C',
  thesis: 'D',
  online: 'EB/OL',
  other: 'Z',
}

export function reference(item: Source, style: CitationStyle, order?: number): string {
  const authors = names(item, style)
  const { title, year, volume, issue, pages, publication, publisher, place, doi } = item
  const index = style !== 'apa' && order ? '[' + order + '] ' : ''
  const link = sourceUrl(item)
  const vol = (volume ?? '') + (issue ? '(' + issue + ')' : '')
  if (!title) return index + (link ?? authors)
  if (style === 'apa') {
    const lead = authors
      ? [sentence(authors), year && '(' + year + ').', sentence(title)]
      : [sentence(title), year && '(' + year + ').']
    const container =
      item.type === 'book'
        ? publisher
        : item.type === 'conference'
          ? join([publication && 'In ' + publication, pages && '(pp. ' + pages + ')', publisher], ', ')
          : join([publication || publisher, vol, pages], ', ')
    return join([...lead, sentence(container ?? ''), link], ' ')
  }
  if (style === 'ieee') {
    const work = item.type === 'book' ? title : '“' + title + '”'
    const details = join(
      [
        authors,
        work,
        publication || publisher,
        volume && 'vol. ' + volume,
        issue && 'no. ' + issue,
        pages && 'pp. ' + pages,
        year,
        doi ? 'doi: ' + doi : link,
      ],
      ', ',
    )
    return index + sentence(details)
  }
  const lead = title + '[' + recordTypes[item.type] + ']'
  const imprint = join([place, publisher], ': ')
  const medium =
    item.type === 'journal'
      ? join([publication, year, vol], ', ')
      : item.type === 'conference'
        ? join([publication, imprint, year], ', ')
        : join([imprint || publication, year], ', ')
  const body = join([lead, join([medium, pages], ': ')], item.type === 'conference' ? '//' : '. ')
  return index + join([sentence(authors), sentence(body), doi ? 'DOI: ' + doi : link], ' ')
}

function apaInText(source: Source, locator?: string): string {
  const family = source.authors.map((name) => western(name)?.last ?? name)
  const text = family.length > 2 ? family[0] + ' et al.' : family.join(' & ')
  return '(' + join([text || source.title || source.doi, source.year, locator], ', ') + ')'
}

/** Keep groups 1 and 2 reserved for the key and locator. Code fences
 * (including open-ended examples) and inline code consume the entire span
 * with no key so preview, Word, lookup and repair see the same references. */
export const citationTokens = () =>
  /(?<!\\)\[@([\w:.-]+)(?:,[^\S\r\n]*([^\]\r\n]+))?\]|^ {0,3}(`{3,})(?!`)[^`\n]*(?:\n|$)[\s\S]*?(?:^ {0,3}\3`*[ \t]*\r?$|(?![\s\S]))|^ {0,3}(~{3,})(?!~)[^\n]*(?:\n|$)[\s\S]*?(?:^ {0,3}\4~*[ \t]*\r?$|(?![\s\S]))|(?<!`)(`+)(?!`)(?:(?!\5)[^\n])*\5(?!`)/gm

export function citationLabel(source: Source, style: CitationStyle, order: number, locator?: string) {
  const at = locator?.trim()
  if (style === 'apa') return apaInText(source, at)
  const number = '[' + order + ']'
  if (!at) return number
  return style === 'ieee' ? '[' + order + ', ' + at + ']' : number + '（' + at + '）'
}

export function citationLocation(text: string, key: string) {
  for (const match of text.matchAll(citationTokens())) {
    if (match[1] === key) return { offset: match.index, length: match[0].length }
  }
}

export function compileCitations(text: string, sources: Source[], style: CitationStyle) {
  const available = new Map(sources.map((entry) => [entry.key, entry]))
  const ordered: Source[] = []
  const unresolved = new Set<string>()
  const used = new Map<string, number>()
  const body = text.replace(citationTokens(), (token, key?: string, locator?: string) => {
    if (!key) return token
    const source = available.get(key)
    if (!source) {
      unresolved.add(key)
      return token
    }
    if (!used.has(key)) {
      ordered.push(source)
      used.set(key, ordered.length)
    }
    return citationLabel(source, style, used.get(key)!, locator)
  })
  if (style === 'apa')
    ordered.sort((a, b) => (a.authors[0] ?? a.title).localeCompare(b.authors[0] ?? b.title))
  const references = ordered.map((entry, i) => reference(entry, style, i + 1))
  const heading = [...body.matchAll(/^#{1,6}\s+(.+)$/gm)].at(-1)?.[1].trim()
  const hasReferenceHeading = !!heading && /^(?:参考文献|references)$/i.test(heading)
  const markdown = references.length
    ? body.trimEnd() + (hasReferenceHeading ? '\n\n' : '\n\n## 参考文献\n\n') + references.join('\n\n')
    : body
  return { body, markdown, references, unresolved: [...unresolved], ordered, hasReferenceHeading }
}
