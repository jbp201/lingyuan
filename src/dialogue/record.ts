import type { ChatEntry } from '../core/types'
import { entryText } from '../core/history'
import { redactShare } from '../sync/wire'
import { sourceList } from '../ui/Sources'

export type Line = { id: string; role: ChatEntry['role']; at: number; text: string; links: string }
export type Format = {
  title: string
  asked: string
  answered: string
  timed: boolean
  links: boolean
  hidden: string
}
export const defaults: Format = {
  title: '对话节选',
  asked: '提问',
  answered: '灵元',
  timed: false,
  links: false,
  hidden: '',
}
export type Section = { order: number; heading: string; note: string; role: Line['role']; text: string }
export type Document = { title: string; sections: Section[]; counts: number; body: string }
export function available(items: ChatEntry[]): Line[] {
  const rows: Line[] = []
  for (const m of items) {
    if (m.state && m.state !== 'done') continue
    const text = redactShare(entryText(m))
    if (!text.trim()) continue
    rows.push({ id: m.id, role: m.role, at: m.at, text, links: redactShare(sourceList(m)) })
  }
  return rows
}
const pieces = (s: string) =>
  [
    ...new Set(
      s
        .split(/\r?\n/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length)
const escape = (s: string) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')
export function prepare(rows: Line[], opt: Format): Document {
  if (!rows.length) throw Error('请先勾选需要的消息。')
  if (rows.length > 200) throw Error('每份最多整理 200 条消息，请分批选择。')
  if (!opt.title.trim()) throw Error('请填写本次导出的标题。')
  const names = pieces(opt.hidden)
  if (names.length > 60 || names.some((v) => v.length > 100))
    throw Error('最多 60 行要隐去的词，每项 100 个字符以内。')
  const search = names.length ? new RegExp(names.map(escape).join('|'), 'gu') : undefined
  let counts = 0
  const clean = (value: string) => {
    const raw = redactShare(value)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF\p{Cs}]/gu, '')
    if (!search) return raw
    return raw.replace(search, () => {
      counts++
      return '〔已隐去〕'
    })
  }
  let total = 0
  const sections: Section[] = rows.map((r, i) => {
    const heading = clean(
      (r.role === 'user' ? opt.asked : opt.answered).trim() || (r.role === 'user' ? '提问' : '灵元'),
    )
    const note = opt.timed ? clean(new Date(r.at).toLocaleString('zh-CN', { hour12: false })) : ''
    const text = clean(r.text + (opt.links ? r.links : ''))
    if (!text.trim()) throw Error('有消息没有可用文字，请返回选择后取消该项。')
    total += text.length
    if (total > 200000) throw Error('本次内容超过 20 万字符。可以减少条目或分批导出。')
    return { order: i + 1, heading, note, text, role: r.role }
  })
  const title = clean(opt.title.trim())
  const body = sections
    .map(
      (row) =>
        '## ' + row.order + '　' + row.heading + (row.note ? '　' + row.note : '') + '\n\n' + row.text,
    )
    .join('\n\n')
  return { title, sections, counts, body }
}
