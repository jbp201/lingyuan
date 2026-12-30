import type { Paper, ThesisAnchor, ThesisLayout, ThesisRules } from '../../model'
import { splitTableRow } from '../../sheets/delimited'

export type Heading = { title: string; at: number; line: number; level: number }
export type PlannedHeading = Heading & {
  front: boolean
  chapter: number
  label: string
  removed: string
  display: string
  toc: boolean
  breakBefore: boolean
}
export type Plan = {
  start: number
  end: number
  headings: PlannedHeading[]
  byLine: Map<number, PlannedHeading>
  error?: string
}
export function coverTitleLine(text: string, headings: Heading[], layout: ThesisLayout, cover: boolean) {
  const title = headings[0]
  return cover && layout.rules.omitCoverTitle && title?.level === 1 && !text.slice(0, title.at).trim()
    ? title.line
    : undefined
}
export type Caption = {
  type: 'figure' | 'table'
  line: number
  block: number
  text: string
  prefix: string
  removed: string
  serial: number
  chapter: number
}

export const fenceAt = (line: string) => line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1] ?? ''
export const closesFence = (line: string, fence: string) => {
  const match = fenceAt(line)
  return match[0] === fence[0] && match.length >= fence.length && !line.trim().slice(match.length).trim()
}

/** One-based source lines and UTF-16 offsets. Examples in code and display equations
 * cannot become accidental section boundaries. */
function walk(text: string, visit: (value: string, line: number, at: number) => void) {
  let offset = 0,
    fence = '',
    math = '',
    footnote = false
  for (const [index, raw] of text.split('\n').entries()) {
    const at = offset
    offset += raw.length + 1
    const value = raw.replace(/\r$/, '')
    if (fence) {
      if (closesFence(value, fence)) fence = ''
      continue
    }
    if (math) {
      if (value.includes(math)) math = ''
      continue
    }
    fence = fenceAt(value)
    if (fence) continue
    if (footnote && /^( {2,}|\t)\S/.test(value)) continue
    footnote = /^ {0,3}\[\^([^\s\]]{1,80})\]:/.test(value)
    if (footnote) continue
    const opening = value.trimStart().match(/^(?:\$\$|\\\[|\\begin\{(equation\*?|align\*?|gather\*?)\})/)
    if (opening) {
      const end = opening[1] ? '\\end{' + opening[1] + '}' : opening[0] === '$$' ? '$$' : '\\]'
      if (
        !value.trimStart().slice(opening[0].length).includes(end) &&
        text.indexOf(end, at + raw.length + 1) >= 0
      )
        math = end
      continue
    }
    visit(value, index + 1, at)
  }
}

export { walk as walkPaperLines }

export function pageBreaksOf(text: string) {
  const result = new Set<number>()
  if (text.includes('<!-- page -->'))
    walk(text, (value, n) => {
      if (value.trim() === '<!-- page -->') result.add(n)
    })
  return result
}
export function outlineOf(text: string): Heading[] {
  const titles: Heading[] = []
  if (!text.includes('#')) return titles
  walk(text, (line, n, at) => {
    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/)
    if (heading && heading[2].trim())
      titles.push({
        title: heading[2].trim(),
        level: heading[1].length,
        line: n,
        at: at + line.indexOf('#'),
      })
  })
  return titles
}
export function anchorFor(headings: Heading[], line: number): ThesisAnchor | undefined {
  const found = headings.find((h) => h.line === line && h.level === 2)
  if (!found) return
  const rows = headings.filter((h) => h.level === 2 && h.title === found.title)
  return { title: found.title, line, occurrence: rows.indexOf(found) + 1, count: rows.length }
}
export function findAnchor(headings: Heading[], anchor?: ThesisAnchor) {
  if (!anchor) return
  const rows = headings.filter((h) => h.level === 2 && h.title === anchor.title)
  if (rows.length !== anchor.count) return
  if (rows.length === 1) return rows[0]
  const row = rows[anchor.occurrence - 1]
  if (row?.line === anchor.line) return row
}
function chapterPrefix(title: string, depth: number) {
  const candidate = title.match(
    /^(?:第[一二三四五六七八九十百千万〇零两\d]+章|(\d{1,3}(?:[.．]\d{1,3}){0,2}))(?:[、:：．.]?[ \t　]+|[、:：](?!\d))(?=\S)/,
  )
  if (!candidate) return ''
  if (candidate[1] ? candidate[1].split(/[.．]/).length !== depth : depth !== 1) return ''
  return candidate[0]
}
export function planFor(headings: Heading[], layout: ThesisLayout): Plan {
  const { rules } = layout
  const start = layout.start ? findAnchor(headings, layout.start)?.line : 1
  const end = layout.end ? findAnchor(headings, layout.end)?.line : Infinity
  let error = !start
    ? '正文起点已更改、删除或无法区分，请在论文排版中重新选择。'
    : !end
      ? '章节结束位置已更改或重复，请在论文排版中重新选择。'
      : end <= start
        ? '章节结束位置须在正文起点之后。'
        : ''
  let main = 0
  const numbers = [0, 0, 0]
  const rows = headings.map((item): PlannedHeading => {
    const { level, title, line } = item
    const depth = level - 1
    const front = line < (start ?? 1)
    const body = !front && line < (end ?? Infinity)
    if (!front && level === 2) main++
    let label = '',
      removed = ''
    if (body && depth >= 1 && depth <= 3) {
      if (rules.numbering !== 'keep' && numbers.slice(0, depth - 1).some((n) => n === 0))
        error ||= `第 ${line} 行缺少上一级标题。请补齐标题层级，或选择保留原编号。`
      numbers[depth - 1]++
      numbers.fill(0, depth)
      if (rules.numbering !== 'keep') {
        label =
          rules.numbering === 'chapter' && depth === 1
            ? `第${numbers[0]}章`
            : numbers.slice(0, depth).join('.')
        removed = rules.preserveHeadingText ? '' : chapterPrefix(title, depth)
      }
    }
    return {
      ...item,
      front,
      label,
      removed,
      chapter: body ? numbers[0] : 0,
      display: label ? label + '　' + title.slice(removed.length) : title,
      toc: depth > 0 && depth <= rules.depth && (!front || rules.includeFront),
      breakBefore: rules.newChapter && !front && main > 1 && depth === 1,
    }
  })
  return {
    start: start ?? 1,
    end: end ?? Infinity,
    headings: rows,
    byLine: new Map(rows.map((row) => [row.line, row])),
    error,
  }
}

export const tableCaption = (value: string) => value.trim().match(/^表题[：:]\s*(\S.*)$/)?.[1]
export const pictureLine = (value: string) => value.trim().match(/^!\[([^\]]*)\]\((lyfig-[\w-]+)\)$/)
export const tableAt = (line: string, rule?: string) =>
  !!line.includes('|') &&
  !!rule?.includes('|') &&
  splitTableRow(rule).every((part) => /^:?-{3,}:?$/.test(part))
export const continuesTable = (value: string | undefined) =>
  !!value?.includes('|') && !/^ {0,3}(?:#{1,6}[ \t]|`{3,}|~{3,}|表题[：:]|!\[)/.test(value)

/** Headers are plain text. An inline Markdown link must not add a clickable target here. */
export function headerText(header: ThesisRules['header'], title: string, author: string, chapter?: string) {
  const label =
    header === 'authorTitle'
      ? [author, title].filter(Boolean).join('　·　')
      : header === 'title'
        ? title
        : header === 'chapter'
          ? chapter || ''
          : ''
  return label
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/(\*\*|~~|`)([^`\n]+?)\1/g, '$2')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

/** A table title is recognized only when attached to a real Markdown table. */
export function captionsOf(text: string, plan: Plan, rules: ThesisRules, figures?: Paper['figures']) {
  const result = new Map<number, Caption>()
  if (!text.includes('表题') && !text.includes('](lyfig-')) return result
  const counts = { figure: 0, table: 0 }
  let chapter = 0
  let candidate: { line: number; value: string } | undefined
  const lines = text.split('\n')
  function add(type: Caption['type'], line: number, block: number, raw: string) {
    const label = type === 'table' ? '表' : '图'
    const active = rules.captions === 'continuous' || (rules.captions === 'chapter' && chapter > 0)
    const local = rules.captions === 'chapter' ? chapter : 0
    const serial = active ? ++counts[type] : 0
    const marker =
      type === 'table'
        ? /^表\s*\d{1,3}(?:[.．\-–]\d{1,3})?[ \t　、：:]+(?=\S)/
        : /^图\s*\d{1,3}(?:[.．\-–]\d{1,3})?[ \t　、：:]+(?=\S)/
    const removed = active ? (raw.match(marker)?.[0] ?? '') : ''
    const prefix = active ? label + ' ' + (local ? local + '-' : '') + serial + '　' : ''
    result.set(line, {
      type,
      line,
      block,
      text: raw.slice(removed.length),
      prefix,
      removed,
      serial,
      chapter: local,
    })
  }
  walk(text, (value, line) => {
    const row = plan.byLine.get(line)
    if (row?.level === 2) {
      chapter = row.chapter
      if (rules.captions === 'chapter') counts.figure = counts.table = 0
    }
    const picture = pictureLine(value)
    if (picture && picture[1].trim() && figures?.[picture[2]]) add('figure', line, line, picture[1].trim())
    if (
      candidate &&
      (line - candidate.line === 1 || (line - candidate.line === 2 && !lines[line - 2].trim())) &&
      tableAt(value, lines[line])
    )
      add('table', candidate.line, line, candidate.value)
    if (!value.trim()) return
    const caption = tableCaption(value)
    candidate = caption ? { line, value: caption } : undefined
  })
  return result
}
export function stripPrefix(text: string, removed: string) {
  return removed && text.startsWith(removed) ? text.slice(removed.length) : text
}

export interface CaptionTarget {
  title: string
  label: string
  line: number
  at: number
  end: number
  blockEnd: number
  figure: boolean
}
export function captionTargets(text: string) {
  const rows = text.split('\n')
  const options: CaptionTarget[] = []
  let candidate: { title: string; line: number; at: number; end: number } | undefined
  let inTable = false
  walk(text, (value, line, at) => {
    if (inTable && continuesTable(value)) {
      options.at(-1)!.blockEnd = at + value.length
      return
    }
    inTable = false
    const image = pictureLine(value)
    if (image) {
      const start = at + value.indexOf('![') + 2
      options.push({
        line,
        at: start,
        end: start + image[1].length,
        title: image[1],
        label: image[1] || '本机图片',
        figure: true,
        blockEnd: at + value.length,
      })
    } else if (tableAt(value, rows[line])) {
      const use =
        candidate &&
        (line === candidate.line + 1 || (line === candidate.line + 2 && !rows[line - 2].trim()))
          ? candidate
          : undefined
      options.push({
        line,
        at: use?.at ?? at,
        end: use?.end ?? at,
        title: use?.title ?? '',
        label: splitTableRow(value).join(' · '),
        figure: false,
        blockEnd: at + value.length,
      })
      inTable = true
    }
    if (!value.trim()) return
    const caption = tableCaption(value)
    candidate = caption ? { title: caption, line, at, end: at + value.length } : undefined
  })
  return options
}
