import { type Transcript } from './model'
import type { Options } from './plan'
import { field } from './validate'

const key = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
export const speakerOf = (value: string) => value.trim().replace(/\s+/g, ' ')
interface People {
  labels: string[]
  taken: Set<string>
}
const cache = new WeakMap<Transcript, People>()

/** Alias numbers are assigned once from this transcript, not from a filtered
 * delivery. Never allocate an existing label as somebody else's pseudonym. */
function peopleOf(record: Transcript) {
  const old = cache.get(record)
  if (old) return old
  const unique = new Set<string>(),
    taken = new Set<string>()
  function reserve(value?: string) {
    if (!value?.includes('发言人')) return
    for (const hit of value.matchAll(/发言人[ \t　]*([0-9０-９]{1,8})/gu)) {
      const number = Number(hit[1].normalize('NFKC'))
      if (number > 0) taken.add('发言人 ' + number)
    }
  }
  reserve(record.title)
  for (const row of [...record.cues].sort((a, b) => a.start - b.start)) {
    if (row.speaker?.trim()) {
      const raw = speakerOf(row.speaker)
      unique.add(raw)
      taken.add(key(raw))
    }
    reserve(row.text)
    reserve(row.note)
    reserve(row.owner)
    reserve(row.due)
  }
  const result = { labels: [...unique], taken }
  cache.set(record, result)
  return result
}

export function aliasesFor(record: Transcript, custom: ReadonlyMap<string, string>) {
  const { labels, taken } = peopleOf(record)
  const blocked = new Set(taken),
    original = new Set(labels.map(key))
  const assigned = new Set<string>()
  const names = new Map<string, string>()
  let error = ''
  for (const label of labels) {
    const alias = speakerOf(custom.get(label) ?? '')
    if (!alias) continue
    const k = key(alias)
    if (original.has(k)) error = '代号与稿件中的发言人原名相同，请换一个代号。'
    if (assigned.has(k)) error = '有不同发言人使用同一代号，请分别命名。'
    assigned.add(k)
    blocked.add(k)
  }
  let next = 0
  for (const label of labels) {
    let alias = speakerOf(custom.get(label) ?? '')
    if (!alias) {
      do {
        alias = '发言人 ' + ++next
      } while (blocked.has(alias))
      blocked.add(alias)
    }
    names.set(label, alias)
  }
  return { names, error }
}

const word = (char?: string) => !!char && /[a-zA-Z0-9_]/.test(char)
type Bucket = { terms: Map<string, string>; sizes: number[] }
/** Longest match of either an original speaker or an existing alias.
 * Insertions are never scanned again. Do not turn “Ann” inside “Anna” into a label. */
function matcher(names: ReadonlyMap<string, string>) {
  const groups = new Map<string, Bucket>()
  function add(token: string, value: string) {
    const initial = token[0]
    let group = groups.get(initial)
    if (!group) {
      group = { terms: new Map(), sizes: [] }
      groups.set(initial, group)
    }
    group.terms.set(token, value)
    if (!group.sizes.includes(token.length)) group.sizes.push(token.length)
  }
  for (const [raw, alias] of names) {
    add(raw, alias)
    add(alias, alias)
  }
  for (const group of groups.values()) group.sizes.sort((a, b) => b - a)
  return (text: string, replace: (alias: string) => string) => {
    let at = 0,
      output = ''
    for (let i = 0; i < text.length; i++) {
      const group = groups.get(text[i])
      if (!group) continue
      for (const size of group.sizes) {
        if (i + size > text.length) continue
        const raw = text.slice(i, i + size)
        const alias = group.terms.get(raw)
        if (alias === undefined) continue
        const inside = (word(raw[0]) && word(text[i - 1])) || (word(raw[size - 1]) && word(text[i + size]))
        if (raw !== alias && !inside) {
          output += text.slice(at, i) + replace(alias)
          at = i + size
        }
        i += size - 1
        break
      }
    }
    return at ? output + text.slice(at) : text
  }
}

export function privacy(record: Transcript, o: Options) {
  if (o.hideTerms && o.terms.length > 7800)
    throw new Error('隐去清单过长。请精简到 60 项以内，每项最多 120 字符。')
  const hidden = o.hideTerms
    ? [
        ...new Set(
          o.terms
            .split(/\r\n?|\n/)
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ]
    : []
  if (o.hideTerms && !hidden.length) throw new Error('请填写要隐去的文字，或关闭指定文字替换。')
  if (hidden.length > 60 || hidden.some((v) => v.length > 120))
    throw new Error('一次最多替换 60 项，每项最多 120 字符。')
  const pattern = hidden.length
    ? new RegExp(
        hidden
          .sort((a, b) => b.length - a.length)
          .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|'),
        'gu',
      )
    : undefined
  const aliases = o.names === 'alias' ? aliasesFor(record, o.aliases) : undefined
  if (aliases?.error) throw new Error(aliases.error)
  const names = aliases?.names
  if (names) {
    const actual = new Set<string>()
    for (const alias of names.values()) {
      field(alias, 40, '临时代号')
      const label = key(pattern ? alias.replace(pattern, '〔已隐去〕') : alias)
      if (actual.has(label)) throw new Error('隐去指定文字后代号重复，请核对代号和替换词。')
      actual.add(label)
    }
  }
  const swap = names?.size && o.replaceNames ? matcher(names) : undefined
  let masked = 0,
    swapped = 0
  const scrub = (text: string) =>
    pattern
      ? text.replace(pattern, () => {
          masked++
          return '〔已隐去〕'
        })
      : text
  const substitute = (alias: string) => {
    swapped++
    return scrub(alias)
  }
  function content(text: string) {
    if (!swap) return scrub(text)
    let pos = 0,
      output = ''
    // A user-specified phrase has priority over any overlapping speaker name.
    if (pattern)
      for (const match of text.matchAll(pattern)) {
        output += swap(text.slice(pos, match.index), substitute) + '〔已隐去〕'
        pos = match.index + match[0].length
        masked++
      }
    return output + swap(text.slice(pos), substitute)
  }
  function speaker(value: string) {
    const raw = speakerOf(value)
    return scrub(names?.get(raw) || raw)
  }
  return { content, speaker, hits: () => masked, swapped: () => swapped }
}
