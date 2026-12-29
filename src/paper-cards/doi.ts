import { findDoi } from '../studio/research/citations'
import { maxMentions, type Mention } from './model'

// Restrict outbound identifiers to a single well-delimited DOI. Unsupported
// punctuation is left in the reply for manual inspection, never sent as prose.
const prefix = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i
const exact = /^10\.\d{4,9}\/[-._;()/:+a-z0-9]+$/i
export function canonicalDoi(value: unknown): string {
  if (typeof value !== 'string' || value.length > 580) return ''
  let token = value.trim().replace(prefix, '')
  if (token.includes('%')) {
    try {
      token = decodeURIComponent(token)
    } catch {
      return ''
    }
  }
  if (!exact.test(token) || token.length > 220) return ''
  const id = findDoi(token).toLowerCase()
  if (!exact.test(id)) return ''
  const suffix = id.slice(id.indexOf('/') + 1)
  if (!/[a-z0-9]/i.test(suffix) || suffix.includes('//') || /(?:^|\/)\.{1,2}(?:$|\/)/.test(suffix))
    return ''
  return id
}

const candidate =
  /(?<![a-z0-9_.])10\.\d{4,9}(?:\/|%2[fF])(?:[-._()/:+a-z0-9]|;(?!10\.\d{4,9}\/)|%[a-f0-9]{2})+/gi
const clean = (text: string) => text.replace(/[*_`>#]/g, '').trim()
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((x) => x.trim().replace(/\\\|/g, '|'))
const clue = (s: string | undefined, max: number) => {
  const value = s && clean(s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'))
  if (!value || value.length > max || /^(?:[-–—…]+|未知|待核对?|无|N\/A)$/i.test(value)) return
  return value
}
/** Read only explicitly labelled columns in a complete Markdown table.
 * These strings stay in the untrusted clue, never in a Publication. */
function tableClues(text: string) {
  const clues = new Map<number, Partial<Mention>>()
  if (!text.includes('|')) return clues
  let previous: string[] = []
  let header: string[] = []
  for (const match of text.slice(0, 350000).matchAll(/[^\n]*(?:\n|$)/g)) {
    const raw = match[0]
    const values = raw.includes('|') && raw.length <= 2500 ? cells(raw) : []
    if (values.length < 2 || values.length > 20) {
      header = []
      previous = []
      continue
    }
    if (previous.length === values.length && values.every((value) => /^:?-{2,}:?$/.test(value))) {
      const names = previous.map((value) => clean(value).replace(/\s+/g, '').toLowerCase())
      header = names.includes('doi') ? names : []
    } else if (header.length === values.length) {
      const ids = new Set(
        Array.from(values[header.indexOf('doi')].matchAll(candidate), (m) => canonicalDoi(m[0])).filter(
          Boolean,
        ),
      )
      if (ids.size === 1) {
        const field = (pattern: RegExp, n = 130) =>
          clue(values[header.findIndex((key) => pattern.test(key))], n)
        const year = field(/^(?:年|年份|出版年|发表年份?|year)$/, 4)
        const partial = {
          title: field(/^(?:(?:文献|论文|文章)?(?:标题|题名|题目|名称)|title)$/, 220),
          authors: field(/^(?:作者|第一作者|作者名单|authors?)$/),
          publication: field(/^(?:来源|期刊|刊名|期刊\/会议|刊物|出版物|journal|venue|source)$/),
          year: year && /^[1-9]\d{3}$/.test(year) ? year : undefined,
          context: raw.trim().slice(0, 420),
        }
        for (const hit of raw.matchAll(candidate)) {
          if (ids.has(canonicalDoi(hit[0]))) clues.set(match.index! + hit.index!, partial)
          if (clues.size >= maxMentions * 2) return clues
        }
      }
    } else header = []
    previous = values
  }
  return clues
}
function describe(text: string, start: number, end: number, doi: string): Mention {
  const left =
    text
      .slice(Math.max(0, start - 135), start)
      .split(/\r?\n/)
      .at(-1) ?? ''
  const right = text.slice(end, end + 75).split(/\r?\n/, 1)[0]
  const prior = left.replace(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi[：:]\s*)$/i, '').trim()
  const title =
    prior.match(/\[([^\]]{4,125})\]\(\s*$/)?.[1] ??
    prior.match(/《([^》]{2,110})》[^《]*$/)?.[1] ??
    prior.match(/(?:题名|标题|title)\s*[:：]\s*([^。；;\n]{2,100})/i)?.[1]
  const year = Array.from(left.matchAll(/(?:^|[^\d])((?:18|19|20|21)\d{2})(?!\d)/g)).at(-1)?.[1]
  return {
    doi,
    context: (left + text.slice(start, end) + right).trim(),
    count: 1,
    title: title && !/^(?:doi|链接|原文|论文|查看)(?:\s*\d+)?$/i.test(title) ? clean(title) : undefined,
    year,
  }
}

/** Suggestions only. Never parse model-authored metadata, JSON or a
 * serialized search result into trusted records. */
export function mentions(text: string) {
  const items = new Map<string, Mention>()
  if (typeof text !== 'string' || !text.includes('10.')) return { items, limited: false }
  const tables = tableClues(text)
  let scanned = 0
  for (const hit of text.matchAll(candidate)) {
    if (++scanned > maxMentions * 20) return { items, limited: true }
    const at = hit.index!,
      end = at + hit[0].length
    if (/[%@=\\]/.test(text[end] ?? '')) continue
    const doi = canonicalDoi(hit[0])
    if (!doi) continue
    const existing = items.get(doi)
    if (existing) {
      existing.count++
      const table = tables.get(at)
      if (!existing.title && table?.title) Object.assign(existing, table)
      continue
    }
    if (items.size >= maxMentions) return { items, limited: true }
    items.set(doi, { ...describe(text, at, end, doi), ...tables.get(at) })
  }
  return { items, limited: false }
}
