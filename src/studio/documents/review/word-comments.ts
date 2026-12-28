import { Paragraph, TextRun, type ICommentOptions } from 'docx'
import { unzipSync, zipSync } from 'fflate'
import type { Paper, ReviewThread } from '../../model'
import type { ExportNotice } from '../typesetting'
import { parseXml, runText, serialize, word, words, xmlSpace } from '../word-xml'
import { anchored, reviewOf, sourceLine, statuses } from './notes'

const paragraph = (text: string) =>
  new Paragraph({
    children: text.split('\n').map(
      (line, i) =>
        new TextRun({
          text: line,
          break: i ? 1 : undefined,
          size: 20,
          font: { ascii: 'Calibri', eastAsia: '宋体' },
        }),
    ),
  })

export function wordNotes(paper: Paper) {
  const threads = reviewOf(paper).threads
  const comments: ICommentOptions[] = []
  let serial = threads.length
  for (const [index, thread] of threads.entries()) {
    const id = index + 1
    const extras = [
      ...(thread.suggestion !== undefined ? ['建议修改　' + (thread.suggestion || '〔删除选区〕')] : []),
      ...(thread.original ? ['批注时原文　' + thread.original] : []),
      '处理状态　' + statuses[thread.status],
    ]
    comments.push({
      id,
      author: thread.author,
      date: thread.created ? new Date(thread.created) : undefined,
      resolved: thread.status !== 'open',
      children: [paragraph(thread.message), ...extras.map(paragraph)],
    })
    for (const reply of thread.replies) {
      comments.push({
        id: ++serial,
        parentId: id,
        author: reply.author,
        date: reply.created ? new Date(reply.created) : undefined,
        children: [paragraph(reply.text)],
      })
    }
  }
  return { children: comments }
}

function mark(doc: Document, tag: string, id: number) {
  const element = doc.createElementNS(word, 'w:' + tag)
  element.setAttributeNS(word, 'w:id', String(id))
  return element
}
function reference(doc: Document, id: number) {
  const run = doc.createElementNS(word, 'w:r')
  const props = doc.createElementNS(word, 'w:rPr')
  const style = doc.createElementNS(word, 'w:rStyle')
  style.setAttributeNS(word, 'w:val', 'CommentReference')
  props.append(style)
  run.append(props, mark(doc, 'commentReference', id))
  return run
}
function splitRun(paragraph: Element, position: number) {
  let offset = 0
  for (const part of words(paragraph, 't')) {
    const value = part.textContent || ''
    const end = offset + value.length
    if (position < end) {
      const run = part.parentElement
      if (!run || run.parentElement !== paragraph || run.localName !== 'r' || words(run, 't').length !== 1)
        throw new Error('批注跨越复杂字段。')
      if (position === offset) return run
      const right = run.cloneNode(true) as Element
      part.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
      part.textContent = value.slice(0, position - offset)
      const remainder = words(right, 't')[0]
      remainder.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
      remainder.textContent = value.slice(position - offset)
      run.after(right)
      return right
    }
    offset = end
  }
  return null
}
function place(doc: Document, p: Element, id: number, start: number, end: number) {
  const after = splitRun(p, end)
  const first = splitRun(p, start)
  if (!first) throw new Error('选区没有可定位的文字。')
  p.insertBefore(mark(doc, 'commentRangeStart', id), first)
  p.insertBefore(mark(doc, 'commentRangeEnd', id), after)
  p.insertBefore(reference(doc, id), after)
}
function visible(text: string) {
  return text
    .replace(/^(?:#{1,6}|[-+*>])\s+/, '')
    .replace(/\*\*|~~|`/g, '')
    .trim()
}
type Row = { paragraph: Element; text: string }
function locate(thread: ReviewThread, paragraphs: Row[]) {
  const { anchor } = thread
  const quote = visible(anchor.quote)
  if (!quote) return
  const matches: { row: Row; at: number; score: number }[] = []
  const before = visible(anchor.before.split('\n').at(-1) || '').slice(-20)
  const after = visible(anchor.after.split('\n')[0]).slice(0, 20)
  for (const row of paragraphs) {
    for (let at = row.text.indexOf(quote); at >= 0; at = row.text.indexOf(quote, at + quote.length)) {
      const score =
        Number(!!before && row.text.slice(0, at).trimEnd().endsWith(before)) +
        Number(
          !!after &&
            row.text
              .slice(at + quote.length)
              .trimStart()
              .startsWith(after),
        )
      matches.push({ row, at, score })
    }
  }
  const [best, next] = matches.sort((a, b) => b.score - a.score)
  if (best && (!next || best.score > next.score))
    return { p: best.row.paragraph, start: best.at, end: best.at + quote.length }
}

function appendix(doc: Document, body: Element, first: boolean, id: number) {
  const section = Array.from(body.children).find((c) => c.localName === 'sectPr') || null
  if (first) {
    const heading = doc.createElementNS(word, 'w:p')
    heading.append(runText(doc, '需核对位置的批注'))
    body.insertBefore(heading, section)
  }
  const label = '第 ' + id + ' 条批注（原句见批注内容）'
  const p = doc.createElementNS(word, 'w:p')
  p.append(runText(doc, label))
  body.insertBefore(p, section)
  place(doc, p, id, 0, label.length)
}

export function attachWordComments(bytes: Uint8Array, paper: Paper, warnings: ExportNotice[]) {
  const threads = reviewOf(paper).threads
  if (!threads.length) return bytes
  const parts = unzipSync(bytes)
  const doc = parseXml(parts['word/document.xml'])
  const body = words(doc, 'body')[0]
  const paragraphs = words(body, 'p').map((paragraph) => ({
    paragraph,
    text: words(paragraph, 't')
      .map((n) => n.textContent || '')
      .join(''),
  }))
  let unmatched = 0
  for (const [i, thread] of threads.entries()) {
    const target = anchored(paper.text, thread.anchor) ? locate(thread, paragraphs) : undefined
    if (target) {
      try {
        place(doc, target.p, i + 1, target.start, target.end)
        continue
      } catch {
        /* Unsupported inline structure: keep the comment and a visible review target. */
      }
    }
    appendix(doc, body, unmatched++ === 0, i + 1)
    warnings.push({
      line: thread.anchor.detached ? 0 : sourceLine(paper.text, thread.anchor.start),
      source: thread.original,
      reason: '第 ' + (i + 1) + ' 条批注在导出版中没有唯一文字位置，已附在文末。',
    })
  }
  parts['word/document.xml'] = serialize(doc)
  return zipSync(parts, { level: 4 })
}
