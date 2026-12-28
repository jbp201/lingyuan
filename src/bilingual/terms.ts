import { readDelimited } from '../studio/sheets/delimited'
import { maxTermChars, maxTerms, type Direction, type Term } from './model'
import { termSurface } from './passages'

export const keyOf = (value: string) => value.trim().normalize('NFKC').toLowerCase()
export const pair = (term: Term, direction: Direction) =>
  direction === 'en-zh' ? [term.en, term.zh] : [term.zh, term.en]

export function withTerm(terms: Term[], term: Term, index?: number) {
  const en = term.en.trim(),
    zh = term.zh.trim()
  if (!en || !zh || /[\p{Cc}]/u.test(en + zh)) throw new Error('请填写单行英文和中文术语。')
  if (Math.max(en.length, zh.length) > maxTermChars)
    throw new Error(`每项术语最多 ${maxTermChars} 个字符。`)
  if (
    terms.some((item, i) => i !== index && (keyOf(item.en) === keyOf(en) || keyOf(item.zh) === keyOf(zh)))
  )
    throw new Error('已有相同的英文或中文术语，请直接编辑原条目。')
  const next = terms.slice()
  if (index === undefined) next.unshift({ en, zh })
  else next[index] = { en, zh }
  if (next.length > maxTerms) throw new Error(`术语表最多保留 ${maxTerms} 条。`)
  return next
}

export function pasteTerms(terms: Term[], text: string) {
  if (text.length > 60_000) throw new Error('术语内容过多，请分批粘贴。')
  const rows = readDelimited(text.trim(), text.includes('\t') ? '\t' : ',')
  if (rows[0]?.[0] === '英文' && rows[0]?.[1] === '中文') rows.shift()
  let next = terms
  for (const [i, line] of rows.entries()) {
    if (line.every((cell) => !cell.trim())) continue
    if (line.length !== 2) throw new Error(`第 ${i + 1} 行应有两列，英文在前，中文在后。`)
    const [en, zh] = line
    if (next.some((entry) => keyOf(entry.en) === keyOf(en) && keyOf(entry.zh) === keyOf(zh))) continue
    try {
      next = withTerm(next, { en, zh })
    } catch (e) {
      throw new Error(`第 ${i + 1} 行 · ${e instanceof Error ? e.message : '内容无效'}`)
    }
  }
  if (next === terms) throw new Error('没有可添加的新术语。')
  return next
}

type Hit = { index: number; text: string; term: Term }
export type Matcher = (text: string) => Hit[]
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Prefer the longest phrase. An English term such as “rate” must not match “separate”. */
export function matcher(terms: Term[], direction: Direction): Matcher {
  if (!terms.length) return () => []
  const available = new Map(terms.map((term) => [pair(term, direction)[0].toLowerCase(), term]))
  const choices = [...available.keys()].sort((a, b) => b.length - a.length).map(escape)
  const regex = new RegExp(choices.join('|'), 'giu')
  return (text) => {
    const hits: Hit[] = []
    for (const m of termSurface(text).matchAll(regex)) {
      const term = available.get(m[0].toLowerCase())
      if (!term) continue
      const index = m.index
      if (
        direction === 'en-zh' &&
        ((/^[a-z0-9]/i.test(m[0]) && /[a-z0-9]/i.test(text[index - 1] ?? '')) ||
          (/[a-z0-9]$/i.test(m[0]) && /[a-z0-9]/i.test(text[index + m[0].length] ?? '')))
      )
        continue
      hits.push({ index, text: m[0], term })
    }
    return hits
  }
}

export function missingTerms(source: string, translated: string, match: Matcher, direction: Direction) {
  const target = keyOf(translated)
  return [...new Set(match(source).map(({ term }) => pair(term, direction)[1]))].filter(
    (t) => !target.includes(keyOf(t)),
  )
}

export function numbersDiffer(source: string, translated: string) {
  const numbers = (s: string) =>
    s
      .normalize('NFKC')
      .match(/\d+(?:\.\d+)?/g)
      ?.sort()
      .join('|') ?? ''
  return numbers(source) !== numbers(translated)
}
