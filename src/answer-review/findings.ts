import type { Attempt, TeamRecord } from '../team/contracts'
import { letters } from '../team/presets'
import { cleaned } from '../conversation-context/policy'
import { partsOf, sourceFor, type Part, type Subject } from './source'

export type Finding = {
  id: string
  lane: string
  name: string
  tag: string
  quote: string
  title: string
  text: string
}
export type Link = { part?: Part; where: string; warning?: string; verified: boolean; suggestion?: Part }
export type Row = { finding: Finding; link: Link }
export type Group = { part?: Part; rows: Row[] }
const marker = /[\[【〔［]\s*([QAqa答问])\s*([0-9０-９]{1,4})\s*[\]】〕］]/u
const quoted =
  /^\s*(?:>\s*|(?:[-*]\s*)?(?:\*\*)?(?:原句|引句|原话|原文摘录|引用|原文|摘录)(?:\*\*)?\s*[：:]\s*(?:\*\*)?)/u
const heading = /^\s{0,3}#{1,4}\s+/u
const leader = /^\s*(?:(?:#{1,4}|[-+*])\s*|(?:问题\s*)?[0-9]{1,3}[.、)）]\s*)?(?:\*\*)?\s*/u
const quotePairs = [
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
  ["'", "'"],
  ['‘', '’'],
  ['\x60', '\x60'],
]
function unquote(value: string) {
  let s = value.trim()
  s = s.replace(quoted, '').trim()
  const label = marker.exec(s)
  if (label?.index === 0) s = s.slice(label[0].length).trim()
  for (const [left, right] of quotePairs)
    if (s.length > 1 && s.startsWith(left) && s.endsWith(right)) return s.slice(1, -1)
  return s
}
function tagOf(row: string) {
  const refs = new Set<string>()
  for (const m of row.matchAll(new RegExp(marker, 'gu'))) {
    const side = /[Qq问]/u.test(m[1]) ? 'Q' : 'A'
    refs.add(side + Number(m[2].normalize('NFKC')))
  }
  // A prompt reference may accompany the assessed answer. If multiple
  // answers are mentioned, only an unambiguous verbatim quote can link it.
  const answer = [...refs].filter((x) => x.startsWith('A'))
  return answer.length === 1 ? answer[0] : refs.size === 1 ? [...refs][0] : ''
}

function sections(text: string) {
  const chunks: string[][] = []
  let current: string[] = []
  let code = ''
  for (const row of text.trim().split(/\r?\n/u)) {
    const fence = /^\s*(\x60{3,}|~{3,})/u.exec(row)
    if (fence) code = code ? (code[0] === fence[1][0] ? '' : code) : fence[1]
    const starts = heading.test(row) || marker.exec(row.replace(leader, ''))?.index === 0
    if (!code && starts && current.some((line) => line.trim()) && chunks.length < 49) {
      chunks.push(current)
      current = []
    }
    current.push(row)
  }
  if (current.length) chunks.push(current)
  return chunks
}

/** Interpret only explicit references. Every response remains available
 * unchanged, including a reply which doesn't follow the requested layout. */
export function findings(call: Attempt, lane: string): Finding[] {
  if (call.state !== 'done' || !call.text.trim()) return []
  const groups = sections(call.text)
  const items: Finding[] = []
  for (const [index, lines] of groups.entries()) {
    const ordinary = lines.filter((line) => !quoted.test(line) && line.trim())
    const first = ordinary[0]?.trim() || ''
    const tag = tagOf(first)
    const quote = unquote(
      lines
        .filter((line) => quoted.test(line))
        .map((line) => line.replace(quoted, ''))
        .join('\n'),
    )
    const named = heading.test(first) || !!tag
    const title = named
      ? first
          .replace(leader, '')
          .replace(new RegExp(marker, 'gu'), (m: string) => (tag && tagOf(m) === tag ? '' : m))
          .replace(/\*\*/g, '')
          .replace(/^[：:\s\-–—]+/u, '')
          .trim()
      : ''
    const text = (named ? ordinary.slice(1) : ordinary).join('\n').trim()
    if (!text && (!title || (!tag && !quote && heading.test(first) && groups.length > 1))) continue
    items.push({ id: call.id + '/' + index, lane, name: call.role, tag, quote, title, text })
  }
  return items.length
    ? items
    : [{ id: call.id + '/0', lane, name: call.role, tag: '', quote: '', title: '', text: call.text.trim() }]
}

export function linkFinding(parts: Part[], finding: Finding, manual?: string): Link {
  const { quote, tag } = finding
  const marked = parts.find((p) => p.tag === (manual || tag))
  if (quote && quote.replace(/[\s\p{P}\p{S}]/gu, '').length < 2)
    return {
      part: marked,
      where: manual ? '手动关联' : '引句过短',
      verified: false,
      warning: '引句过短，无法可靠核对。',
    }
  const exact = !!quote && !!marked?.text.includes(quote)
  if (manual && marked)
    return {
      part: marked,
      where: '手动关联',
      verified: exact,
      warning: quote && !exact ? '引句与所选句段不一致，请核对。' : undefined,
    }
  if (marked) {
    if (!quote) return { part: marked, where: '按编号定位', verified: false }
    if (exact) return { part: marked, where: '引句与送审文字一致', verified: true }
    const other = quote.length >= 4 ? parts.filter((p) => p.text.includes(quote)) : []
    const hint =
      other.length === 1 ? '原话出现在 ' + other[0].tag + '，请核对编号。' : '请检查引句是否被改写。'
    return {
      part: marked,
      where: '引句不符',
      verified: false,
      warning: '引句不在 ' + marked.tag + ' 中。' + hint,
      suggestion: other.length === 1 ? other[0] : undefined,
    }
  }
  if (tag) {
    const matches = quote.length >= 4 ? parts.filter((p) => p.text.includes(quote)) : []
    return {
      where: '编号不存在',
      verified: false,
      warning: '本次未提供 ' + tag + '，请对照送审文字。',
      suggestion: matches.length === 1 ? matches[0] : undefined,
    }
  }
  if (quote && quote.length >= 4) {
    const matches = parts.filter((p) => p.text.includes(quote))
    if (matches.length === 1) return { part: matches[0], where: '按原话定位', verified: true }
    if (matches.length > 1)
      return { where: '多处有相同文字', verified: false, warning: '请手动选择对应的句段。' }
  }
  return {
    where: '未定位',
    verified: false,
    warning: quote ? '无法按引句唯一定位，请核对送审文字。' : undefined,
  }
}
export function initialCalls(doc: TeamRecord) {
  return doc.calls.filter((c) => c.action === 'initial' && !c.retryOf)
}

export function findingsFor(doc: TeamRecord) {
  return initialCalls(doc).flatMap((call) => {
    const i = doc.members.findIndex((m) => m.id === call.member)
    return findings(call, letters[i] || '评审')
  })
}
export function compare(doc: TeamRecord, items: Finding[], choices: Record<string, string>) {
  const parts = partsOf(doc)
  const groups = new Map<string, Group>()
  for (const finding of items) {
    const link = linkFinding(parts, finding, choices[finding.id])
    const key = link.part?.tag || '?'
    const group = groups.get(key) || { part: link.part, rows: [] }
    group.rows.push({ finding, link })
    groups.set(key, group)
  }
  const result: Group[] = []
  for (const side of ['A', 'Q'])
    for (const part of parts) {
      const group = groups.get(part.tag)
      if (side === part.side && group) result.push(group)
    }
  const extra = groups.get('?')
  if (extra) result.push(extra)
  return result
}
export function selectedRows(groups: Group[], selected: Set<string>): Row[] {
  return groups.flatMap((g) => g.rows.filter((row) => selected.has(row.finding.id)))
}
export function prepareDraft(source: Subject, rows: Row[], quotes: boolean) {
  if (!rows.length) return ''
  const lines = ['以下为模型的复核意见，仅依据送审文字，仍需人工核对。']
  for (const [i, { finding, link }] of rows.entries()) {
    const where = link.part ? link.part.tag : '未定位'
    const reference = link.part && sourceFor(source, link.part)
    const type =
      (link.where === '手动关联' ? ' · 手动关联' : '') +
      (link.warning ? ' · 引用待核' : '') +
      (link.part && !reference ? ' · 已编辑摘录' : '')
    lines.push('', i + 1 + '. ' + finding.name + ' · ' + where + type)
    if (quotes && link.part)
      lines.push((reference ? '原文节选' : '送审摘录') + '「' + link.part.text + '」')
    lines.push([finding.title, finding.text].filter(Boolean).join('\n'))
  }
  return cleaned(lines.join('\n'))
}
