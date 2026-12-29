import type { Paper, Work } from '../studio/model'
import { sourceLine } from '../studio/documents/review/notes'
import { applyChanges, compareText, type Change } from '../studio/documents/review/compare'
import type { Origin } from './records'
import { corresponds, type Reply, type Request } from './packet'

function once(text: string, sample: string) {
  if (!sample) return -1
  const start = text.indexOf(sample)
  return start >= 0 && text.indexOf(sample, start + 1) < 0 ? start : -1
}
export function outgoing(work: Work<Paper>, start: number, request: Request): Origin {
  const text = work.content.text,
    end = start + request.base.length
  if (start < 0 || text.slice(start, end) !== request.base) throw Error('文稿已变化，请重新选取内容。')
  const left = text.slice(Math.max(0, start - 68), start),
    right = text.slice(end, end + 68)
  return {
    side: 'home',
    work: work.id,
    revision: work.revision,
    request,
    start,
    left,
    right,
    unique: once(text, left + request.base + right) !== -1,
  }
}
export function locate(record: Origin, work: Work<Paper>) {
  if (work.id !== record.work) throw Error('找不到对应的文稿。')
  const text = work.content.text
  const {
    request: { base },
    left,
    right,
    start,
  } = record
  if (work.revision === record.revision && text.slice(start, start + base.length) === base)
    return { start, body: base }
  if (!left && !right) return { start: 0, body: text }
  if (!record.unique) return
  const exact = once(text, left + base + right)
  if (exact >= 0) return { start: exact + left.length, body: base }
  // Locate both original boundaries before comparing a concurrently edited passage.
  const l = left ? once(text, left) : 0,
    r = right ? once(text, right) : text.length
  if (l < 0 || r < l + left.length) return
  const from = l + left.length
  return { start: from, body: text.slice(from, r) }
}
type State = 'clean' | 'same' | 'both' | 'blocked'
export type ReviewRow = {
  remote: Change
  status: State
  current: string
  target?: Change
  note?: string
}

const end = (item: Change) => item.start + item.before.length
const sameSpan = (a: Change, b: Change) => a.start === b.start && a.before === b.before
function touch(a: Change, b: Change) {
  if (!a.before.length && !b.before.length) return a.start === b.start
  if (!a.before.length) return a.start >= b.start && a.start <= end(b)
  if (!b.before.length) return b.start >= a.start && b.start <= end(a)
  return a.start < end(b) && b.start < end(a)
}
function uniqueNearby(base: string, body: string, delta: Change, offset: number) {
  // After a concurrent edit a repeated quote must still be recognizable at the mapped location.
  if (delta.before && once(base, delta.before) >= 0) return true
  const a = Math.max(0, delta.start - 38)
  const section = base.slice(a, end(delta) + 38)
  return once(base, section) === a && once(body, section) === offset - (delta.start - a)
}
function proposalLines(base: string, input: string) {
  if (base.includes('\r\n')) return input.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')
  return input.replace(/\r\n?/g, '\n')
}

export function review(record: Origin, work: Work<Paper>, packet: Reply) {
  if (!corresponds(record.request, packet)) throw Error('回稿与本机返修记录不符。')
  const range = locate(record, work)
  if (!range) throw Error('原选段的上下文已经改变或不唯一。请保留当前文稿，另存回稿后手动核对。')
  const base = record.request.base
  const incoming = proposalLines(base, packet.revised)
  const changes = compareText(base, incoming)
  const own = compareText(base, range.body)
  if (changes.length > 300 || own.length > 900) throw Error('两端改动较多。请将回稿另存，按章节分开比较。')
  const rows = changes.map<ReviewRow>((remote) => {
    const overlaps = own.filter((item) => touch(remote, item))
    const same = overlaps.find((item) => sameSpan(item, remote))
    if (range.body === incoming || (same && same.after === remote.after))
      return { remote, status: 'same', current: remote.after }
    const blocked = (note: string): ReviewRow => ({
      remote,
      status: 'blocked',
      current: overlaps.map((x) => x.after).join('\n'),
      note,
    })
    if (overlaps.length && !(same && overlaps.length === 1))
      return blocked('两端修改的范围交错。请在原文中手动合并。')
    const shift = own
      .filter((local) => local !== same && end(local) <= remote.start)
      .reduce((n, l) => n + l.after.length - l.before.length, 0)
    const pos = remote.start + shift
    const current = same ? same.after : remote.before
    if (pos < 0 || range.body.slice(pos, pos + current.length) !== current)
      return blocked('未能确认新位置。')
    if (own.length && !same && !uniqueNearby(base, range.body, remote, pos))
      return blocked('同一原句出现多次或插入点已变动。')
    const start = range.start + pos
    const target = {
      start,
      line: sourceLine(work.content.text, start),
      before: current,
      after: remote.after,
    }
    return { remote, status: same ? 'both' : 'clean', current, target }
  })
  return { rows, locallyEdited: own.length > 0, at: sourceLine(work.content.text, range.start) }
}
export function merge(paper: Paper, rows: ReviewRow[], choices: Map<number, string>) {
  const selected = rows.flatMap((row, i) => {
    const value = choices.get(i)
    if (!row.target || value === undefined || value === row.current) return []
    return [{ ...row.target, after: value }]
  })
  if (!selected.length) throw Error('还没有选择实际修改。')
  const merged = applyChanges(paper, paper.text, selected)
  return { merged, count: selected.length }
}
