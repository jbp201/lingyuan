import type { Source, SourceType } from '../model'
import { uid } from '../model'
import { findDoi } from './citations'

type Item = Record<string, unknown>
const object = (entry: unknown): Item =>
  entry !== null && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Item) : {}
const string = (entry: unknown) =>
  typeof entry === 'string' || typeof entry === 'number' ? String(entry).trim() : ''
const value = (entry: unknown) =>
  string(entry)
    .replace(/<\/?(?:b|i|u|sup|sub|span|em|strong)(?:\s+[^>]*)?>/gi, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
const itemTypes: Record<string, SourceType> = {
  journalArticle: 'journal',
  book: 'book',
  bookSection: 'book',
  conferencePaper: 'conference',
  thesis: 'thesis',
  webpage: 'online',
  blogPost: 'online',
  encyclopediaArticle: 'other',
  report: 'other',
  preprint: 'other',
}
export function authorName(family: string, given: string) {
  if (/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(family + given))
    return family + given
  return [family, given].filter(Boolean).join(', ')
}
export function referenceKey(raw: unknown, fallback = '') {
  const text = string(raw)
  const item = text.match(/\/items\/([a-zA-Z0-9_-]+)\/?$/)?.[1]
  const key = item || (/^https?:\/\//i.test(text) ? '' : text)
  return key.replace(/[^\w.:-]+/g, '-').replace(/^-+|-+$/g, '') || fallback || 'ref-' + uid().slice(0, 8)
}
export function tagText(input: unknown) {
  if (!Array.isArray(input)) return string(input)
  return input
    .map((entry) => value(object(entry).tag || entry))
    .filter(Boolean)
    .join(', ')
}

/** Accept Zotero item data and common JSON envelopes. Never import attachment paths or note objects. */
export function zoteroItem(raw: unknown): Source | undefined {
  const wrapper = object(raw)
  const nested = object(wrapper.data)
  const item = nested.itemType ? nested : wrapper
  const type = string(item.itemType)
  if (!type || ['note', 'annotation', 'attachment'].includes(type)) return
  const url = string(item.url)
  const doi = findDoi(string(item.DOI) || url)
  const title = value(item.title)
  if (!title && !doi) return
  const authors = Array.isArray(item.creators)
    ? item.creators.flatMap((raw) => {
        const person = object(raw)
        if (person.creatorType && person.creatorType !== 'author') return []
        const name = value(person.name) || authorName(value(person.lastName), value(person.firstName))
        return name ? [name] : []
      })
    : []
  const key =
    string(item.citationKey) ||
    string(item.extra).match(/^Citation Key:\s*(\S+)/im)?.[1] ||
    item.key ||
    wrapper.key ||
    item.uri
  return {
    key: referenceKey(key),
    title,
    type: Object.hasOwn(itemTypes, type) ? itemTypes[type] : 'other',
    authors,
    year: string(item.date).match(/(?:^|\D)([12]\d{3})(?:\D|$)/)?.[1],
    publication: value(
      item.publicationTitle ||
        item.proceedingsTitle ||
        item.bookTitle ||
        item.websiteTitle ||
        item.conferenceName,
    ),
    publisher: value(item.publisher || item.university || item.institution),
    place: value(item.place),
    volume: string(item.volume),
    issue: string(item.issue),
    pages: string(item.pages),
    doi,
    url: /^https?:\/\//i.test(url) ? url : undefined,
    abstract: value(item.abstractNote),
    tags: tagText(item.tags),
    provenance: 'local',
  }
}

export function jsonRecords(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  const root = object(raw)
  if (Array.isArray(root.items)) return root.items
  return [raw]
}
