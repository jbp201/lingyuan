import { uid, withoutFence, type Source, type SourceType } from '../model'
import { readCsl } from './csl'
import { findDoi, mergeSources, sourceUrl } from './citations'

const bibType: Record<SourceType, string> = {
  journal: 'article',
  book: 'book',
  conference: 'inproceedings',
  thesis: 'thesis',
  online: 'online',
  other: 'misc',
}
const risType: Record<SourceType, string> = {
  journal: 'JOUR',
  book: 'BOOK',
  conference: 'CPAPER',
  thesis: 'THES',
  online: 'ELEC',
  other: 'GEN',
}

export function sourceKind(value: string): SourceType {
  const type = value.toLowerCase()
  if (/^(article|jour|jfull|journal-article|article-journal)$/.test(type)) return 'journal'
  if (/^(book|ebook|chap|monograph|book-chapter|edited-book|inbook|incollection)$/.test(type)) return 'book'
  if (/proceeding|conference|^conf$|^cpaper$/.test(type)) return 'conference'
  if (/thes|dissertation/.test(type)) return 'thesis'
  if (/web|elec|online/.test(type)) return 'online'
  return 'other'
}

export function newSource(): Source {
  return { key: 'r' + uid().slice(0, 10), title: '', authors: [], type: 'journal', provenance: 'local' }
}

const clean = (text?: string) => text?.replace(/\s+/g, ' ').trim() || undefined
const safeKey = (name: string) => name.replace(/[^\w:.-]+/g, '-').replace(/^-+|-+$/g, '')

function bibValue(text: string): string {
  return text
    .replace(/\\([&%_#$])/g, '$1')
    .replace(/(?<!\\)[{}]/g, '')
    .replace(/\\([{}])/g, '$1')
    .replace(/[\t\r\n ]+/g, ' ')
    .trim()
}

function groupAt(text: string, at: number): [string, number] {
  const start = text[at]
  const stop = start === '{' ? '}' : start === '(' ? ')' : '"'
  let depth = 1
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === stop) {
      if (--depth === 0) return [text.slice(at + 1, i), i + 1]
    } else if (text[i] === start && start !== '"') depth++
  }
  throw new Error('BibTeX 中有未闭合的括号或引号。')
}

function bibAuthors(value: string) {
  const names: string[] = []
  let depth = 0,
    at = 0
  for (const match of value.matchAll(/\\.|[{}]|\s+and\s+/gi)) {
    if (match[0] === '{') depth++
    else if (match[0] === '}') depth = Math.max(0, depth - 1)
    else if (!depth && !match[0].startsWith('\\')) {
      names.push(bibValue(value.slice(at, match.index)))
      at = match.index! + match[0].length
    }
  }
  names.push(bibValue(value.slice(at)))
  return names.filter(Boolean)
}

function parseBib(text: string): Source[] {
  const items: Source[] = []
  const head = /@([a-zA-Z]+)\s*[{(]/g
  const prop = /([\w-]+)\s*=\s*/g
  for (let match = head.exec(text); match; match = head.exec(text)) {
    const [body, end] = groupAt(text, head.lastIndex - 1)
    head.lastIndex = end
    if (/^(comment|preamble|string)$/i.test(match[1])) continue
    const comma = body.indexOf(',')
    if (comma < 0) continue
    const fields: Record<string, string> = Object.create(null)
    let authors: string[] = []
    prop.lastIndex = comma + 1
    for (let pair = prop.exec(body); pair; pair = prop.exec(body)) {
      const from = prop.lastIndex
      let value: string
      if (/^["{]/.test(body[from])) {
        const group = groupAt(body, from)
        value = group[0]
        prop.lastIndex = group[1]
      } else {
        const next = body.indexOf(',', from)
        prop.lastIndex = next < 0 ? body.length : next
        value = body.slice(from, prop.lastIndex)
      }
      if (pair[1].toLowerCase() === 'author') authors = bibAuthors(value)
      fields[pair[1].toLowerCase()] = bibValue(value)
    }
    const item = newSource()
    const f = fields
    items.push({
      ...item,
      key: safeKey(body.slice(0, comma)) || item.key,
      type: sourceKind(match[1]),
      title: f.title || '',
      authors,
      year: (f.year || f.date)?.match(/\d{4}/)?.[0],
      publication: f.journal || f.journaltitle || f.booktitle,
      publisher: f.publisher || f.school || f.institution,
      place: f.address || f.location,
      volume: f.volume,
      issue: f.number || f.issue,
      pages: f.pages?.replace(/---?/g, '–'),
      doi: findDoi(f.doi || f.url || ''),
      url: f.url,
      abstract: f.abstract,
      tags: f.keywords,
      notes: f.note,
    })
  }
  return items
}

function parseRis(text: string): Source[] {
  const items: Source[] = []
  let fields: Record<string, string[]> = {}
  let last = ''
  function flush() {
    if (!fields.TY) return
    const field = (...keys: string[]) => clean(keys.map((key) => fields[key]?.[0]).find(Boolean))
    const doi = findDoi(field('DO', 'UR') ?? '')
    items.push({
      ...newSource(),
      type: sourceKind(field('TY') ?? ''),
      title: field('TI', 'T1', 'CT') ?? '',
      authors: fields.AU ?? fields.A1 ?? [],
      year: field('PY', 'Y1', 'DA')?.match(/\d{4}/)?.[0],
      publication: field('JF', 'JO', 'T2', 'JA'),
      publisher: field('PB'),
      place: field('CY', 'PP'),
      volume: field('VL'),
      issue: field('IS'),
      pages: [field('SP'), field('EP')].filter(Boolean).join('–'),
      doi,
      url: field('UR'),
      abstract: field('AB', 'N2'),
      notes: fields.N1?.join('\n'),
      tags: fields.KW?.join(', '),
    })
    fields = {}
    last = ''
  }
  for (const line of text.split(/\r?\n/)) {
    const pair = /^([A-Z0-9]{2})\s*-\s*(.*)$/.exec(line.trim())
    if (pair) {
      if (pair[1] === 'ER' || pair[1] === 'TY') flush()
      if (pair[1] !== 'ER') {
        last = pair[1]
        ;(fields[last] ??= []).push(pair[2].trim())
      }
    } else if (last && line.trim()) {
      const values = fields[last]
      values[values.length - 1] += ' ' + line.trim()
    }
  }
  flush()
  return items
}

export function parseSources(input: string): Source[] {
  const text = withoutFence(input)
    .replace(/^\uFEFF/, '')
    .trim()
  if (!text) return []
  if (text.length > 6_000_000) throw new Error('每次导入题录请控制在 6 MB 内。')
  if (/^\s*(?:\[\s*\{|\{\s*")/.test(text)) {
    try {
      return mergeSources([], readCsl(text)).items
    } catch (e) {
      if (e instanceof SyntaxError) throw new Error('CSL JSON 结构不完整，请检查导出文件。')
      throw e
    }
  }
  const parsed = /@[a-z]+\s*[{(]/i.test(text)
    ? parseBib(text)
    : /^TY\s*-/m.test(text)
      ? parseRis(text)
      : text
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => {
            const doi = findDoi(line)
            const rest = line
              .replace(/^\s*\[\d+\]\s*/, '')
              .replace(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)/gi, '')
              .replace(doi, '')
              .replace(/^[,.\s;]+|[,.\s;]+$/g, '')
            return { ...newSource(), type: 'other' as const, doi, title: rest }
          })
  const items = parsed.filter((item) => item.title || item.doi)
  if (!items.length) throw new Error('没有识别到题名或 DOI，请检查题录格式。')
  if (items.length > 3000) throw new Error('每个文献库单次最多导入 3000 条题录。')
  return mergeSources([], items).items
}

export function asBibTex(sources: Source[]): string {
  const escape = (value: string) => value.replace(/[{}%&#_$]/g, (c) => '\\' + c).replace(/\r?\n/g, ' ')
  const keys = new Set<string>()
  return sources
    .map((s, index) => {
      const base = safeKey(s.key) || 'ref-' + (index + 1)
      let key = base
      for (let n = 2; keys.has(key); n++) key = base + '-' + n
      keys.add(key)
      const fields: Record<string, string | undefined> = {
        title: s.title,
        author: s.authors.join(' and '),
        year: s.year,
        [s.type === 'conference' ? 'booktitle' : 'journal']: s.publication,
        volume: s.volume,
        number: s.issue,
        pages: s.pages?.replace(/[–—]/g, '--'),
        [s.type === 'thesis' ? 'school' : 'publisher']: s.publisher,
        address: s.place,
        doi: s.doi,
        url: s.url,
        abstract: s.abstract,
        keywords: s.tags,
        note: s.notes,
      }
      return (
        '@' +
        bibType[s.type] +
        '{' +
        key +
        ',\n' +
        Object.entries(fields)
          .flatMap(([name, value]) => {
            if (!value) return []
            const content =
              name === 'author'
                ? s.authors
                    .map((author) =>
                      /\s+and\s+|\b(?:university|organization|institute|committee|association|group|laboratory|consortium|team)\b/i.test(
                        author,
                      )
                        ? '{' + escape(author) + '}'
                        : escape(author),
                    )
                    .join(' and ')
                : escape(value)
            return ['  ' + name + ' = {' + content + '}']
          })
          .join(',\n') +
        '\n}'
      )
    })
    .join('\n\n')
}

export function asRis(sources: Source[]): string {
  return sources
    .map((s) => {
      const row = (name: string, value?: string) => (clean(value) ? name + '  - ' + clean(value) : '')
      const [first, last] = s.pages?.split(/(?:--|[-–—])/g, 2) ?? []
      return [
        row('TY', risType[s.type]),
        row('TI', s.title),
        ...s.authors.map((a) => row('AU', a)),
        row('PY', s.year),
        row(s.type === 'journal' ? 'JF' : 'T2', s.publication),
        row('VL', s.volume),
        row('IS', s.issue),
        row('SP', first),
        row('EP', last),
        row('PB', s.publisher),
        row('CY', s.place),
        row('DO', s.doi),
        row('UR', s.url || sourceUrl(s)),
        row('AB', s.abstract),
        row('N1', s.notes),
        ...(s.tags ?? '').split(/[;,，；]/g).map((tag) => row('KW', tag)),
        'ER  -',
      ]
        .filter(Boolean)
        .join('\r\n')
    })
    .join('\r\n\r\n')
}
