import type { Paper, ThesisLayout } from '../../model'
import {
  captionsOf,
  closesFence,
  continuesTable,
  fenceAt,
  outlineOf,
  pictureLine,
  planFor,
  tableAt,
  tableCaption,
} from '../../documents/thesis/plan'
import { newRules } from '../../documents/thesis/schema'
import { splitTableRow } from '../../sheets/delimited'
import type { Chapter, PaperItem, PaperParts } from './model'

const speaker = /^(?:>\s*)?(?:讲稿|备注|演讲备注|讲者备注|演讲者备注|notes?)\s*[：:]\s*/i
export const speakerText = (value: string) => value.replace(speaker, '')
type Piece = Pick<PaperItem, 'kind' | 'text' | 'label'> &
  Partial<Pick<PaperItem, 'caption' | 'figure' | 'grid' | 'problem'>>

function formulaAt(lines: string[], first: number) {
  const head = lines[first].trim()
  const start = head.match(/^(\$\$|\\\[|\\begin\{equation\*?\})/)
  if (!start) return
  const end = start[0] === '$$' ? '$$' : start[0] === '\\[' ? '\\]' : start[0].replace('begin', 'end')
  const chunks: string[] = []
  for (let n = first; n < lines.length; n++) {
    if (n !== first && (/^ {0,3}#{1,6}[ \t]/.test(lines[n]) || fenceAt(lines[n]))) break
    const row = n === first ? head.slice(start[0].length) : lines[n].trim()
    const at = row.indexOf(end)
    if (at >= 0) {
      if (row.slice(at + end.length).trim()) return
      chunks.push(row.slice(0, at))
      const body = chunks.join(' ').trim()
      if (!body) return
      return { last: n, text: '$$' + body + '$$' }
    }
    chunks.push(row)
  }
}

/** Strip hidden comments before examining headings, tables, formulas or footnotes.
 * Preserve line numbers and never join two numeric fragments around an omitted comment. */
function publicText(input: string) {
  const original = input.replace(/\r\n?/g, '\n')
  if (!original.includes('<!--')) return original
  let hidden = false,
    code = ''
  return original
    .split('\n')
    .map((line) => {
      if (!hidden) {
        if (code) {
          if (closesFence(line, code)) code = ''
          return line
        }
        code = fenceAt(line)
        if (code || line.trim() === '<!-- page -->' || !line.includes('<!--')) return line
      }
      let position = 0,
        out = ''
      while (position < line.length) {
        if (hidden) {
          const end = line.indexOf('-->', position)
          if (end === -1) break
          hidden = false
          position = end + 3
          out += ' '
        } else {
          const start = line.indexOf('<!--', position)
          if (start === -1) return out + line.slice(position)
          out += line.slice(position, start)
          position = start + 4
          hidden = true
        }
      }
      return out
    })
    .join('\n')
}

/** Preserve source-line locations while keeping code examples, marked speaker notes,
 * footnote definitions and unselected paragraphs out of the public slides. */
export function paperParts(title: string, paper: Paper): PaperParts {
  const text = publicText(paper.text)
  const lines = text.split('\n')
  const outline = outlineOf(text)
  const plain: ThesisLayout = { version: 1, rules: newRules() }
  const messages: string[] = []
  const chosen = paper.layout?.thesis ?? plain
  let plan = planFor(outline, chosen)
  const rules = plan.error ? plain.rules : chosen.rules
  if (plan.error) {
    messages.push('论文分节位置需重新核对。本次仅使用原始标题和题注。')
    plan = planFor(outline, plain)
  }
  const captionLines = captionsOf(text, plan, rules, paper.figures)
  const byBlock = new Map([...captionLines.values()].map((c) => [c.block, c]))
  const items: PaperItem[] = []
  const chapters: Chapter[] = []
  let current: Chapter = { id: 'intro', title: '文首', level: 1, line: 1, count: 0 }
  let name = title
  const trail: Chapter[] = []
  let fence = '',
    codeBlocks = 0
  const footnotes = new Map<string, string | null>()
  const push = (first: number, last: number, item: Piece) => {
    const path = trail.length ? trail : [current]
    for (const section of path) {
      if (!section.count) chapters.push(section)
      section.count++
    }
    items.push({
      ...item,
      id: item.kind + '-' + (first + 1),
      source: 'paper',
      line: first + 1,
      end: last + 1,
      chapter: current.id,
      ancestors: path.map((section) => section.id),
      heading: path.map((section) => section.title).join(' › '),
    })
  }
  let start = -1
  const flush = (before: number) => {
    if (start < 0) return
    const block = lines.slice(start, before).join('\n')
    if (block.trim())
      push(start, before - 1, { kind: 'text', label: block.trim().slice(0, 130), text: block })
    start = -1
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim()
    const number = i + 1
    if (fence) {
      if (closesFence(raw, fence)) fence = ''
      continue
    }
    if (!line || line === '---' || line === '<!-- page -->') {
      flush(i)
      continue
    }
    fence = fenceAt(raw)
    if (fence) {
      flush(i)
      codeBlocks++
      continue
    }
    const heading = plan.byLine.get(number)
    if (heading) {
      flush(i)
      if (heading.level === 1 && heading === plan.headings[0]) {
        name = heading.title
        continue
      }
      while (trail.length && trail.at(-1)!.level >= heading.level) trail.pop()
      current = {
        id: 'section-' + number,
        title: heading.display,
        level: heading.level,
        line: number,
        count: 0,
      }
      trail.push(current)
      continue
    }
    const def = line.match(/^\[\^([^\]\n\s]+)\]:[ \t]*(.*)$/)
    if (def) {
      flush(i)
      const body = [def[2]]
      while (i + 1 < lines.length && /^( {2,}|\t)\S/.test(lines[i + 1])) body.push(lines[++i].trim())
      footnotes.set(def[1], footnotes.has(def[1]) ? null : body.join(' '))
      continue
    }
    if (speaker.test(line)) {
      flush(i)
      const first = i
      const fragments = [speakerText(line)]
      while (
        i + 1 < lines.length &&
        /^(?:>\s+|[ \t]{2,})\S/.test(lines[i + 1]) &&
        !speaker.test(lines[i + 1].trim())
      )
        fragments.push(lines[++i].trim().replace(/^>\s*/, ''))
      const note = fragments.join('\n')
      if (note.trim()) push(first, i, { kind: 'speaker', text: note, label: note.slice(0, 130) })
      continue
    }
    const image = pictureLine(line)
    if (image || /^!\[[^\]]*\]\([^)]+\)$/.test(line)) {
      flush(i)
      const caption = byBlock.get(number)
      const alt = caption
        ? caption.prefix + caption.text
        : image?.[1] || line.match(/^!\[([^\]]*)\]/)?.[1] || ''
      const figure = image ? paper.figures?.[image[2]] : undefined
      push(i, i, {
        kind: 'figure',
        caption: alt,
        label: alt || '本机插图',
        text: alt,
        figure,
        problem: figure ? undefined : '找不到本机配图。不会读取外部链接。',
      })
      continue
    }
    if (captionLines.get(number)?.type === 'table') {
      flush(i)
      continue
    }
    if (tableAt(raw, lines[i + 1])) {
      flush(i)
      const first = i
      const caption = byBlock.get(number)
      const label = caption ? caption.prefix + caption.text : ''
      const header = splitTableRow(raw)
      const rows: string[][] = []
      i++
      while (i + 1 < lines.length && continuesTable(lines[i + 1])) rows.push(splitTableRow(lines[++i]))
      const valid =
        header.length >= 2 && rows.length > 0 && rows.every((row) => row.length === header.length)
      push(caption ? caption.line - 1 : first, i, {
        kind: 'table',
        label: label || header.join(' · '),
        caption: label,
        text: lines.slice(first, i + 1).join('\n'),
        grid: valid ? { header, rows } : undefined,
        problem: valid ? undefined : '原表缺少数据行或列数不一致。请先在文稿中核对。',
      })
      continue
    }
    const formula = formulaAt(lines, i)
    if (formula) {
      flush(i)
      push(i, formula.last, { kind: 'formula', text: formula.text, label: formula.text.slice(0, 130) })
      i = formula.last
      continue
    }
    // The reading room places a verified citation immediately after the quote block.
    // Keep the literal marker on the same source card, even after a blank separator.
    const previous = items.at(-1)
    if (
      start < 0 &&
      previous?.kind === 'text' &&
      previous.chapter === current.id &&
      /^>\s*/.test(previous.text.trim()) &&
      number - previous.end <= 2 &&
      /^原句出处[ \t　]*\[@[\w:.-]+(?:,\s*[^\]\n]+)?\]$/.test(line)
    ) {
      previous.text = lines.slice(previous.line - 1, number).join('\n')
      previous.end = number
      continue
    }
    if (tableCaption(raw) && !captionLines.has(number))
      messages.push(`第 ${number} 行的表题没有对应的标准表格，按普通文字列出。`)
    if (start < 0) start = i
  }
  flush(lines.length)
  if (codeBlocks) messages.push(`已跳过 ${codeBlocks} 个代码块。`)
  if (fence) messages.push('代码块未闭合，请在正文核对后续内容。')
  if (text !== paper.text.replace(/\r\n?/g, '\n')) messages.push('已跳过隐藏注释，请核对相关段落及表格。')
  return { title: name, workTitle: title, items, chapters, footnotes, messages }
}
