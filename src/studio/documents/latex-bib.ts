import type { Source } from '../model'
import { findDoi } from '../research/citations'

const escapes: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '%': '\\%',
  '#': '\\#',
  $: '\\$',
  '&': '\\&',
  _: '\\_',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
}
export function texText(value: string) {
  return value.replace(/[\u0000-\u001F]/g, ' ').replace(/[\\{}%#$&_~^]/g, (c) => escapes[c])
}
export function webAddress(value: string | undefined) {
  if (!value || !/^https?:\/\//i.test(value) || /[{}\\\r\n]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.username || url.password) return
    return url.href.replaceAll('^', '%5E')
  } catch {
    return
  }
}
function bibField(value?: string) {
  return value ? texText(value.trim().replace(/\s+/g, ' ')) : undefined
}
function entry(s: Source, key: string) {
  const type = {
    journal: 'article',
    conference: 'inproceedings',
    thesis: 'thesis',
    book: 'book',
    online: 'online',
    other: 'misc',
  }[s.type]
  const fields: Record<string, string | undefined> = {
    author: s.authors
      .map((author) => (/\p{Script=Han}/u.test(author) ? '{' + bibField(author) + '}' : bibField(author)))
      .filter(Boolean)
      .join(' and '),
    title: bibField(s.title),
    year: bibField(s.year),
    [s.type === 'conference' ? 'booktitle' : 'journaltitle']: bibField(s.publication),
    volume: bibField(s.volume),
    number: bibField(s.issue),
    pages: bibField(s.pages?.replace(/[–—]/g, '--')),
    [s.type === 'thesis' ? 'institution' : 'publisher']: bibField(s.publisher),
    location: bibField(s.place),
    doi: s.doi && !/[{}\\^]/.test(s.doi) ? findDoi(s.doi) : undefined,
    url: webAddress(s.url),
  }
  const lines = Object.entries(fields).flatMap(([name, value]) =>
    value ? ['  ' + name + ' = {' + value + '}'] : [],
  )
  return '@' + type + '{' + key + ',\n' + lines.join(',\n') + '\n}'
}

/** Only cited records are published, without local labels, private notes or PDF reading links. */
export function referencesForTex(sources: readonly Source[]) {
  const aliases = new Map<string, string>()
  const used = new Set<string>()
  const lines = sources.map((source, i) => {
    const base = /^[a-z0-9][a-z0-9_.:-]{0,100}$/i.test(source.key) ? source.key : 'ref' + (i + 1)
    let key = base
    for (let n = 2; used.has(key.toLowerCase()); n++) key = base + '-' + n
    aliases.set(source.key, key)
    used.add(key.toLowerCase())
    return entry(source, key)
  })
  return { aliases, bib: lines.join('\n\n') + '\n' }
}
