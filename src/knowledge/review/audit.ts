import { findDoi } from '../../studio/research/citations'
import type { Paper, Source } from '../../studio/model'
import { fieldOrder, fields, sameRecord, type Review, type Study, type Support } from './model'
import { supportFor, usable, type Verification } from './verify'

export function pageOf(item: Support) {
  return item.page ?? (item.hit?.source.kind === 'pdf' ? item.hit.locator?.page : undefined)
}
export function location(item: Support) {
  const page = pageOf(item)
  const detail = page ? 'PDF 第 ' + page + ' 页' : item.location
  return detail + (item.printedPage ? ' · 原文页 ' + item.printedPage : '')
}
export function issues(row: Study, audit: Verification) {
  const problems: string[] = []
  const original = audit.records.get(row.id)
  if (!original?.current) problems.push(original?.text || '未检查原件')
  if (row.status === 'exclude' && !row.reason.trim()) problems.push('待填写排除理由')
  if (row.status === 'pending' || row.status === 'later') problems.push('筛选未完成')
  if (row.status !== 'include') return problems
  if (row.source) {
    const s = row.source
    if (!s.title) problems.push('缺少题名')
    if (!s.authors.length) problems.push('作者未提供')
    if (!s.year) problems.push('年份未提供')
    if (s.doi && !findDoi(s.doi)) problems.push('DOI 格式待核对')
    if (s.flag)
      problems.push(
        s.flag === 'withdrawn' ? '关联撤稿标记，不列入正式论据' : '关联更正标记，需核对更新版本',
      )
    if (!row.metadataChecked) problems.push('题录未经人工核对')
  }
  const empty = fieldOrder.filter((key) => !row.values[key].trim())
  const pending = fieldOrder.filter((key) => row.values[key].trim() && !supportFor(row, key, audit).length)
  if (empty.length) problems.push('未填：' + empty.map((k) => fields[k]).join('、'))
  if (pending.length) problems.push('需核对证据：' + pending.map((k) => fields[k]).join('、'))
  const stale = row.evidence.filter((item) => !audit.proofs.get(item.id)?.available)
  if (stale.length) problems.push(stale.length + ' 条摘录已失效或不可访问')
  return problems
}

export interface CitationResult {
  key: string
  marker: string
  line: number
  start: number
  end: number
  title?: string
  row?: Study
  outcome: string
  matched: boolean
}
function matchedRow(source: Source, review: Review) {
  const exact = review.rows.find((row) => row.source && sameRecord(row.source, source))
  if (exact) return exact
  const key = review.rows.find((row) => row.source && row.citation === source.key)
  if (
    key?.source &&
    key.source.title === source.title &&
    key.source.year === source.year &&
    key.source.authors.join('\n') === source.authors.join('\n') &&
    key.source.doi === source.doi
  )
    return key
}
function pageMatch(item: Support, target: string) {
  const pdf = target.match(/PDF\s*第?\s*(\d+)\s*页?/i)
  if (pdf) {
    const printed = target.match(/原文页\s*([^·,，;；]+)/)?.[1]?.trim()
    return pageOf(item) === Number(pdf[1]) && (!printed || printed === item.printedPage?.trim())
  }
  const printed = target.match(/^(?:第|pp?\.?\s*)?\s*(\d+)\s*页?$/i)
  if (printed) return item.printedPage?.trim() === printed[1]
  return target.trim() === location(item)
}
export function auditCitations(paper: Paper, review: Review, state: Verification): CitationResult[] {
  const records = new Map(paper.references.map((s) => [s.key, s]))
  const results: CitationResult[] = []
  const marks = /```[\s\S]*?```|`[^`\n]*`|\[@([\w:.-]+)(?:,\s*([^\]\n]+))?\]/g
  let previous = 0,
    line = 1
  for (const marker of paper.text.matchAll(marks)) {
    const [raw, key, target] = marker
    if (!key) continue
    const at = marker.index!
    for (let cursor = previous; cursor < at; cursor++) if (paper.text[cursor] === '\n') line++
    previous = at
    const ref = records.get(key)
    const row = ref ? matchedRow(ref, review) : undefined
    const entry: CitationResult = {
      key,
      marker: raw,
      start: at,
      end: at + raw.length,
      title: ref?.title,
      line,
      matched: false,
      outcome: '',
      row,
    }
    if (!ref) entry.outcome = '文稿未绑定此题录'
    else if (!row) entry.outcome = '矩阵没有对应文献，或引用键指向其他题录'
    else if (row.status !== 'include') entry.outcome = '引用的文献尚未纳入'
    else if (!state.records.get(row.id)?.current) entry.outcome = '原题录已变化或移除'
    else if (row.source?.flag || ref.flag) entry.outcome = '存在撤稿或更正标记，需回查版本'
    else if (
      !row.source ||
      ref.title !== row.source.title ||
      ref.year !== row.source.year ||
      ref.authors.join('\n') !== row.source.authors.join('\n') ||
      (['publication', 'volume', 'issue', 'pages', 'publisher'] as const).some(
        (k) => (ref[k] || '') !== (row.source?.[k] || ''),
      ) ||
      findDoi(ref.doi || '').toLowerCase() !== findDoi(row.source.doi || '').toLowerCase()
    )
      entry.outcome = '文稿与矩阵的作者、题名、年份或出版信息不一致'
    else if (!row.metadataChecked) entry.outcome = '尚未人工核对著录'
    else {
      const support = row.evidence.filter((item) => usable(row, item, state))
      if (!support.length) entry.outcome = '缺少已核对的原文摘录'
      else if (!target) entry.outcome = '题录一致，正文标记尚未写明位置'
      else if (!support.some((item) => pageMatch(item, target)))
        entry.outcome = '位置与已核对摘录不符，注意 PDF 页序与印刷页码'
      else {
        entry.outcome = '题录及位置匹配'
        entry.matched = true
      }
    }
    results.push(entry)
  }
  return results
}
