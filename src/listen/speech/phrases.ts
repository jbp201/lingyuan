import type { Cue } from '../exports/model'
import { changeRows } from '../edit'
import type { Transcript } from '../exports/model'
export type Phrase = { before?: string; after: string }
export type Finding = {
  id: string
  start: number
  before: string
  after: string
  match: 'literal' | 'same' | 'similar'
}
export type Inquiry = { items: Pick<Cue, 'id' | 'text'>[]; terms: Phrase[]; similar: boolean }
export type Answer = { findings: Finding[]; more: boolean } | { issue: string }
export function termsOf(raw: string) {
  const terms: Phrase[] = []
  const known = new Set<string>()
  for (const [i, entry] of raw.split(/\r?\n/).entries()) {
    const line = entry.trim()
    if (!line || known.has(line)) continue
    known.add(line)
    const names = line.split(/(?:=>|→)/).map((s) => s.trim())
    if (names.length === 2 && names.every((n) => !!n && n.length <= 64) && names[0] !== names[1])
      terms.push({ before: names[0], after: names[1] })
    else if (names.length === 1 && /^[\u3400-\u9fff]{2,16}$/.test(line)) terms.push({ after: line })
    else throw Error('第 ' + (i + 1) + ' 行需填 2 至 16 个汉字，或按「原词 => 正确写法」输入。')
  }
  if (terms.length > 200) throw Error('每次最多使用 200 行词条。')
  return terms
}
export function applyPhrases(record: Transcript, list: Finding[]) {
  const map = new Map<string, Finding[]>()
  for (const entry of list) {
    const row = map.get(entry.id) || []
    row.push(entry)
    map.set(entry.id, row)
  }
  const next = record.cues.map((cue) => {
    const terms = map.get(cue.id)
    if (!terms) return cue
    let end = 0,
      text = ''
    for (const change of terms.sort((a, b) => a.start - b.start)) {
      const stop = change.start + change.before.length
      if (end > change.start) throw Error('同一个位置选了多种改法。请取消重叠的选项。')
      if (cue.text.slice(change.start, stop) !== change.before)
        throw Error('文字已变动，重新查找后再继续。')
      text += cue.text.slice(end, change.start) + change.after
      end = stop
    }
    text += cue.text.slice(end)
    if (text.length > 6000) throw Error('修改后的片段超过 6,000 字，请先拆分。')
    return { ...cue, text, verified: false }
  })
  return changeRows(record, next)
}
