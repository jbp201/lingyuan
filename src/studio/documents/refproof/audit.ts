import type { Paper, Source } from '../../model'
import { citationPage } from '../../reading/citation-pages'
import {
  citationLabel,
  citationTokens,
  compileCitations,
  findDoi,
  reference,
} from '../../research/citations'
import { walkPaperLines } from '../thesis/plan'
import { typeset } from '../typesetting'

export interface Call {
  key: string
  raw: string
  at: number
  line: number
  left: string
  right: string
  locator?: string
  label: string
  lock?: string
  pageNote?: string
  manual?: boolean
}
export type Written = { key: string; line: number; at: number; raw: string }
export interface Entry {
  key: string
  index: number
  source?: Source
  manual?: boolean
  order?: number
  formatted: string
  problems: string[]
  peers: Set<number>
  calls: Call[]
  written: Written[]
}
export interface Proof {
  attached: Entry[]
  entries: Entry[]
  compiled: ReturnType<typeof compileCitations>
  calls: Call[]
  manual: Call[]
  written: Written[]
}
export const brief = (s: string, n = 68) => (s.length <= n ? s : s.slice(0, n - 1) + '…')
const compact = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '')
export const sameDoi = (s: Source) => findDoi(s.doi ?? '').toLowerCase()
export const validKey = (key: string) => /^[\w:.-]{1,160}$/.test(key)
export const notice = (s: Source) =>
  s.flag === 'withdrawn' ? '有撤稿关联标记' : s.flag === 'correction' ? '有更正关联标记' : ''

function fields(item: Source) {
  const issues: string[] = []
  const alert = notice(item)
  if (alert) issues.push(alert)
  const absent = [
    !item.title.trim() && '题名',
    !item.authors.some((a) => a.trim()) && '作者',
    !item.year?.trim() && '年份',
    item.type === 'journal' && !item.publication?.trim() && '期刊名',
    item.type === 'conference' && !item.publication?.trim() && '会议录',
    item.type === 'book' && !item.publisher?.trim() && '出版者',
    item.type === 'thesis' && !item.publisher?.trim() && '学校',
    item.type === 'online' && !item.url?.trim() && !item.doi?.trim() && '链接',
  ].filter(Boolean)
  if (absent.length) issues.push('缺' + absent.join('、'))
  if (item.doi?.trim() && !sameDoi(item)) issues.push('DOI 写法待核')
  if (!validKey(item.key)) issues.push('标识无法直接使用')
  return issues
}
function blankEntry(key: string): Entry {
  return { key, index: -1, formatted: '', problems: [], peers: new Set(), calls: [], written: [] }
}

function duplicates(entries: Entry[], get: (item: Entry) => string | undefined, label: string) {
  const groups = new Map<string, Entry[]>()
  for (const item of entries) {
    const value = get(item)
    if (!value) continue
    const list = groups.get(value)
    if (list) list.push(item)
    else groups.set(value, [item])
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    for (const item of group) {
      item.problems.push(label + ' · ' + group.length + ' 条')
      // Keep large duplicate groups linear. All records remain searchable.
      for (let i = 0; i < Math.min(5, group.length); i++)
        if (item !== group[i]) item.peers.add(group[i].index)
    }
  }
}

const bibliography = /^(?:参考文献|参考资料|引用文献|参考书目|references|bibliography)[：:]?$/i
// Recognize only literal, bounded page/section locators. Never interpret
// a comma-separated citation list as a page number.
const locationText =
  /^(?:(?:PDF\s*)?第\s*\d{1,5}(?:\s*[-–至]\s*\d{1,5})?\s*[页章节](?:\s*·\s*原文页\s*\d{1,5})?|pp?\.\s*\d{1,5}(?:\s*[-–]\s*\d{1,5})?)$/i
function manualCalls(text: string, put: (at: number, raw: string, key: string, locator?: string) => void) {
  const written: Written[] = []
  let ignore = 0
  walkPaperLines(text, (row, line, start) => {
    const h = row.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/)
    if (h && h[1].length <= ignore) ignore = 0
    const label = (h?.[2] ?? row)
      .trim()
      .replace(/^\*\*(.+)\*\*$/, '$1')
      .replace(/^(?:第[\d一二三四五六七八九十]+章|\d+)[、．.\s]*/, '')
    if (bibliography.test(label)) {
      ignore = h?.[1].length ?? 6
      return
    }
    if (h) return
    if (ignore) {
      if (/^(?:附录|致谢|声明|后记|acknowledg(e)?ments|appendix)$/i.test(label)) ignore = 0
      const mark = row.match(/^\s*(?:\[([1-9]\d{0,2})\]|［([１-９1-9][０-９0-9]{0,2})］)\s*(?![(:：])\S/)
      if (mark && !row.includes('[@')) {
        if (written.length >= 3000) throw Error('手写书目超过 3,000 条，请分章核对。')
        written.push({ key: (mark[1] ?? mark[2]).normalize('NFKC'), line, at: start, raw: row })
      }
      return
    }
    if (
      !/[[［]/.test(row) ||
      /[`$\\|<>]|https?:|^\s*(?:>|\[|［|图题[：:]|表题[：:])|示例|例示|举例|占位/i.test(row)
    )
      return
    for (const hit of row.matchAll(
      /\[([1-9]\d{0,2})(?:[,，]\s*([^\[\]\r\n]{1,60}))?\]|［([１-９1-9][０-９0-9]{0,2})］/gu,
    )) {
      const pos = hit.index!
      let raw = hit[0],
        locator = hit[2]?.trim()
      if (hit[2] && !locationText.test(locator)) continue
      const note =
        !locator && row.slice(pos + raw.length, pos + raw.length + 64).match(/^（([^（）\[\]]{1,60})）/)
      if (note && locationText.test(note[1].trim())) {
        raw += note[0]
        locator = note[1].trim()
      }
      const left = row.slice(Math.max(0, pos - 64), pos)
      const before = left.trimEnd()
      const english =
        /\b[a-z]{2,}[, ]+[a-z]{2,}\.?\s+$/i.test(left) &&
        !/\b(?:array|list|index|item|table|fig|figure|formula|equation|section|example|step)\.?$/i.test(
          before,
        )
      const tail = row.slice(pos + raw.length, pos + raw.length + 14).trimStart()
      if (
        (!english && !/[\p{Script=Han}）。，；》”]$/u.test(before)) ||
        /^(?:[\[［\]］(（:：]|[-~～—–、,，]\s*[\[［\d])/.test(tail)
      )
        continue
      if (/(?:图|表|序号|分组|编号|页码|数组|索引|步骤|公式|注释|选项|脚注|段落|第|引文格式)$/.test(before))
        continue
      if (/[[［][^\]］]*$/.test(before)) continue
      put(start + pos, raw, (hit[1] ?? hit[3]).normalize('NFKC'), locator)
    }
  })
  return written
}

export function inspect(paper: Paper): Proof {
  if (paper.text.length > 2_000_000 || paper.references.length > 3000)
    throw Error('本次核对支持 200 万字符、3,000 条本稿题录。请拆分文稿副本后再试。')
  const { text, references, citationStyle: style } = paper
  const starts = [0]
  for (let i = 0; i < text.length; i++)
    if (text[i] === '\n') {
      starts.push(i + 1)
      if (starts.length > 100000) throw Error('当前文稿超过 10 万行，请分章核对。')
    }
  const marks: RegExpMatchArray[] = []
  for (const hit of text.matchAll(citationTokens()))
    if (hit[1]) {
      marks.push(hit)
      if (marks.length > 6000) throw Error('当前文稿超过 6,000 处引文，请分章核对。')
    }
  const compiled = compileCitations(text, references, style)
  const attached: Entry[] = references.map((source, index) => ({
    ...blankEntry(source.key),
    source,
    index,
    problems: fields(source),
    formatted: reference(source, style),
  }))
  // This intentionally mirrors the existing compiler's last-record rule.
  const current = new Map(attached.map((item) => [item.key, item]))
  const ordered = compiled.ordered.map((source, index) => {
    const item = current.get(source.key)!
    item.order = index + 1
    item.formatted = compiled.references[index]
    return item
  })
  const missing = new Map<string, Entry>(),
    digits = new Map<string, Entry>()
  const calls: Call[] = [],
    manual: Call[] = []
  // A structured key can be present in a formula or Markdown target. Show
  // its compiler result, but do not write to either language from this UI.
  const mathLines = new Set<number>(),
    targets = new Set<number>()
  if (marks.length && /[$\\]/.test(text)) {
    for (const eq of typeset(text).equations.values())
      if (eq.raw.includes('[@')) {
        for (const [i, part] of eq.raw.split('\n').entries())
          if (part.includes('[@')) mathLines.add(eq.line + i)
      }
  }
  if (marks.length)
    for (const hit of text.matchAll(/(?:https?:\/\/|\]\()[^\s)]*/gi)) {
      for (const inner of hit[0].matchAll(/\[@/g)) targets.add(hit.index! + inner.index!)
    }
  const anchors = paper.review?.threads.filter((t) => !t.anchor.detached).map((t) => t.anchor) ?? []
  function add(at: number, raw: string, key: string, locator?: string, literal = false) {
    let lo = 0,
      hi = starts.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (starts[mid] <= at) lo = mid
      else hi = mid
    }
    const end = at + raw.length,
      lineEnd = (starts[lo + 1] ?? text.length + 1) - 1
    const left = (starts[lo] < at - 38 ? '…' : '') + text.slice(Math.max(starts[lo], at - 38), at)
    const right = text.slice(end, Math.min(end + 55, lineEnd)) + (end + 55 < lineEnd ? '…' : '')
    let row = literal ? digits.get(key) : (current.get(key) ?? missing.get(key))
    if (!row) {
      row = blankEntry(key)
      if (literal) {
        row.manual = true
        digits.set(key, row)
      } else {
        row.problems.push('未关联题录')
        missing.set(key, row)
      }
    }
    const label = row.source && row.order ? citationLabel(row.source, style, row.order, locator) : raw
    const lock = anchors.some((a) => a.start < end && a.start + a.quote.length > at)
      ? '此处有批注，请先在审阅中核对。'
      : /(?:[;；]\s*@|\[@)/.test(locator ?? '')
        ? '疑似复合引文，请在原文逐条核对。'
        : mathLines.has(lo + 1)
          ? '此行含公式内的标记，请在原文核对。'
          : targets.has(at) ||
              (left.endsWith('!') && right.startsWith('(')) ||
              /^\((?:https?:|lyfig-|data:)/i.test(right)
            ? '标记与链接或插图语法重叠，请在原文核对。'
            : undefined
    const call: Call = { at, raw, key, locator, manual: literal, line: lo + 1, left, right, label, lock }
    const page = citationPage(locator)
    if (row.source && page !== undefined) {
      const links = row.source.readings ?? []
      const files = new Set(links.filter((l) => l.page === page).map((l) => l.documentId))
      if (!links.length) call.pageNote = '本条只保留页码文字，未关联 PDF 原页。'
      else if (!files.size) call.pageNote = '此页码不在本条已关联的 PDF 原页中。'
      else if (files.size > 1) call.pageNote = '同一页码对应多份 PDF，请逐份核对。'
      if (call.pageNote && links.length && !row.problems.includes(call.pageNote))
        row.problems.push(call.pageNote)
    }
    row.calls.push(call)
    if (literal) manual.push(call)
    else calls.push(call)
  }
  for (const hit of marks) add(hit.index!, hit[0], hit[1], hit[2])
  const written = manualCalls(text, (at, raw, key, locator) => {
    if (manual.length >= 3000) throw Error('方括号数字标记超过 3,000 处，请分章核对。')
    add(at, raw, key, locator, true)
  })
  for (const item of written) {
    let row = digits.get(item.key)
    if (!row) {
      row = blankEntry(item.key)
      row.manual = true
      digits.set(item.key, row)
    }
    row.written.push(item)
  }
  duplicates(attached, (e) => e.key, '标识重名')
  duplicates(attached, (e) => sameDoi(e.source!), 'DOI 相同')
  duplicates(
    attached,
    (e) => {
      const s = e.source!
      if (!s.year?.trim() || !s.title.trim() || !s.authors[0]?.trim()) return
      return JSON.stringify([compact(s.title), compact(s.authors[0]), s.year.trim()])
    },
    '题名、首作者和年份相同',
  )
  if (style === 'apa')
    duplicates(ordered, (e) => citationLabel(e.source!, style, e.order!), '作者年份标记相同')
  const unused = attached.filter((e) => !e.order)
  const entries = [...missing.values(), ...ordered, ...unused, ...digits.values()]
  return { compiled, attached, entries, calls, manual, written }
}
