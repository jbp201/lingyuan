import type { Thread } from '../core/types'
import { clip } from '../engine/context'
import { boundary, cleaned, excerpt, noteLimit, occupied, pairs, usable, type LocalContext } from './policy'

export type Highlight = { index: number; order: number; question: string; answer: string; weight: number }
export type Collection = {
  carry: string
  rows: Highlight[]
  skipped: number
  prior: number
  stale: boolean
}
const constraint =
  /(?:不要|不可|只用|务必|需要|必须|范围|基准|不得|不再|仍然|预算|限制|不得超过|优先|禁止|要求|改为|纠正|以.{1,80}?为准|\b(?:must|avoid|only|instead)\b)/iu
const outcome =
  /(?:结论|决定|改成|最后|最终|结果|已确认|已完成|下一步|仍需|未完成|暂缓|应当|不支持|局限|风险|待核|尚未|还差|\b(?:result|conclusion|next|limitation|pending)\b)/iu
const value =
  /(?:\d{1,15}(?:\.\d{1,12})?\s{0,4}(?:%|％|元|万|人|年|日|天|月|次|小时|页|周|米|条|个|mg|kg|km)|[0-9]{4}-[0-9]{1,2})/iu
const filler =
  /^(?:好(?:的|了)?[，。！ ]?|谢谢|没问题|明白了?|收到|当然可以|请稍等|ok\b|thanks?\b)[！!，,。：:\s]*$/iu
const plain = (s: string) =>
  s
    .replace(/^[>*#\s]+/u, '')
    .replace(/\*\*/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
function score(s: string) {
  return (constraint.test(s) ? 5 : 0) + (outcome.test(s) ? 4 : 0) + (value.test(s) ? 2 : 0)
}

/** Pick complete, verbatim sentences and keep their order. No model, no
 * generated facts, no quoting audit rows. Gaps are explicitly marked. */
export function passage(text: string, limit: number) {
  const seen = new Set<string>()
  const sentences = text
    .split(/\n+|(?<=[。！？；])|(?<=\.)\s+(?=[A-Z])/u)
    .map(plain)
    .filter((s) => usable(s) && !filler.test(s) && !/^[- |:：]+$/.test(s))
    .filter((s) => {
      const key = s.replace(/^(?:最后|因此|总之|综上所述)[，,：:]\s*/, '')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  if (!sentences.length) return ''
  const all = sentences.join(' ')
  if (all.length <= limit) return all
  const ranked = sentences.map((body, i) => ({
    body,
    i,
    weight: score(body) + (i === 0 ? 2 : 0) + (i === sentences.length - 1 ? 1 : 0),
  }))
  ranked.sort((a, b) => b.weight - a.weight || a.i - b.i)
  const picked = new Set<number>()
  let remaining = limit - 4
  for (const row of ranked) {
    if (!picked.size && row.body.length > remaining)
      return (row.i ? '…' : '') + clip(row.body, limit - 1, '…')
    if (row.body.length > remaining) continue
    picked.add(row.i)
    remaining -= row.body.length + 3
    if (remaining < 7 || picked.size >= 4) break
  }
  let last = -1,
    result = ''
  for (const i of [...picked].sort((a, b) => a - b)) {
    if (i > last + 1) result += '…'
    if (result) result += ' '
    result += sentences[i]
    last = i
  }
  return result + (last < sentences.length - 1 ? '…' : '')
}

export function collect(thread: Thread): Collection {
  if (thread.origin) throw Error('请在原设备打开本机对话。')
  const b = boundary(thread)
  // An approved prior note is the only source for the covered span. Never
  // reintroduce passages deliberately removed during an earlier edit.
  const prior = b.state === 'active' ? b.cut : 0
  const rows: Highlight[] = []
  let skipped = 0
  for (const row of pairs(thread.entries, prior)) {
    if (row.reason) {
      skipped++
      continue
    }
    const question = passage(excerpt(thread.entries[row.user]), 240)
    const answer = passage(excerpt(thread.entries[row.answer]), 360)
    if (!question || !answer) {
      skipped++
      continue
    }
    rows.push({
      index: row.user,
      order: rows.length + 1,
      question,
      answer,
      weight: score(question) + score(answer),
    })
  }
  return { carry: b.note?.text || '', rows, skipped, prior, stale: b.state === 'invalid' }
}
export function recommend({ rows, stale }: Collection, detail = false) {
  const count = detail ? 10 : 6
  const picked = new Set<number>()
  if (stale) return picked
  const take = (r?: Highlight) => {
    if (r && picked.size < count) picked.add(r.index)
  }
  take(rows[0])
  take(rows.at(-1))
  take(rows.at(-2))
  for (const r of [...rows].sort((a, b) => b.weight - a.weight || b.order - a.order)) take(r)
  return picked
}
export function compose(source: Collection, selected: Set<number>, include: boolean, detail: boolean) {
  const parts: string[] = []
  if (include && source.carry) parts.push(source.carry)
  for (const r of source.rows)
    if (selected.has(r.index)) {
      const q = detail ? r.question : passage(r.question, 145)
      const a = detail ? r.answer : passage(r.answer, 215)
      if (q && a) parts.push('问 · ' + q + '\n答 · ' + a)
    }
  return parts.join('\n\n')
}

/** Return exactly the text approved for the next request. Review is local
 * and never silently drops user edits or reveals old redacted content. */
export function inspectNote(input: string) {
  const raw = input.trim()
  if (!raw) return { text: '', error: '请先写下要保留的要点，或勾选可用问答。' }
  if (raw.length > noteLimit) return { text: '', error: '摘录最多 8,000 字符，请缩短后继续。' }
  const text = cleaned(cleaned(raw))
  if (!usable(text)) return { text: '', error: '没有可带入的正文，请改用不含敏感信息的要点。' }
  if (cleaned(text) !== text) return { text: '', error: '摘录格式无法可靠清理，请改用普通文字。' }
  if (text.length > noteLimit) return { text: '', error: '清理后超过 8,000 字符，请缩短后继续。' }
  return { text, error: '', changed: text !== raw }
}
export function checkpoint(thread: Thread, input: string, id: string, at: number): LocalContext {
  if (thread.origin || !thread.entries.length) throw Error('请在有消息的本机对话中整理。')
  if (occupied(thread)) throw Error('请等待当前任务和排队消息结束。')
  const { text, error } = inspectNote(input)
  if (error) throw Error(error)
  return { version: 1, id, thread: thread.id, at, covered: thread.entries.map((m) => m.id), text }
}
