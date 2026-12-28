import { unzipSync, zipSync } from 'fflate'
import { uid, type PaperReview, type ReviewThread } from '../../model'
import { attr, parseXml, serialize, word, words } from '../word-xml'
import { mathToText } from '../read-math'
import { anchorAt, locateQuote, maxHistory, maxThreads, statuses } from './notes'

type ThreadDraft = Omit<ReviewThread, 'anchor' | 'id'> & {
  target: string
  context?: { text: string; offset: number }
}
type Span = { from: number; before: string; after: string; author: string; time: number }
type Range = { text: string; context?: ThreadDraft['context'] }
const date = (input: string) => (Number.isFinite(Date.parse(input)) ? Date.parse(input) : 0)
const xmlAttr = (node: Element, name: string) =>
  Array.from(node.attributes).find((a) => a.localName === name)?.value

function plain(root: Element) {
  return Array.from(root.getElementsByTagNameNS(word, '*'))
    .map((n) =>
      n.localName === 't' ? n.textContent : n.localName === 'br' ? '\n' : n.localName === 'tab' ? '\t' : '',
    )
    .join('')
}

function footnotes(doc: Document, raw: Uint8Array | undefined) {
  const calls = words(doc, 'footnoteReference')
  if (!calls.length || !raw) return []
  const definitions = parseXml(raw)
  mathToText(definitions)
  const texts = new Map(
    words(definitions, 'footnote').map((element) => [
      attr(element, 'id'),
      words(element, 'p').map(plain).join(' ').trim(),
    ]),
  )
  const used = new Map<string, string>()
  for (const call of calls) {
    const id = attr(call, 'id')
    if (!texts.has(id) || !/^\d+$/.test(id)) continue
    used.set(id, texts.get(id)!)
    const marker = doc.createElementNS(word, 'w:t')
    marker.textContent = '[^' + id + ']'
    call.replaceWith(marker)
  }
  return Array.from(used, ([id, text]) => '[^' + id + ']: ' + text)
}

function readEdits(body: Document) {
  const drafts: ThreadDraft[] = []
  const ranges = new Map<string, Range>()
  const active = new Set<string>()
  for (const paragraph of words(body, 'p')) {
    let base = ''
    const edits: Span[] = []
    const begins: { id: string; offset: number }[] = []
    let span: Span | undefined
    const walk = (element: Element, change?: 'ins' | 'del', by?: Element) => {
      const name = element.namespaceURI === word ? element.localName : ''
      if (name === 'p' && element !== paragraph) return
      if (name === 'commentRangeStart') {
        const id = attr(element, 'id')
        ranges.set(id, { text: '' })
        active.add(id)
        begins.push({ id, offset: base.length })
      } else if (name === 'commentRangeEnd') active.delete(attr(element, 'id'))
      else if (name === 'ins' || name === 'del') {
        for (const child of Array.from(element.children)) walk(child, name, element)
      } else if (name === 't' || name === 'delText' || name === 'tab' || name === 'br') {
        const value = name === 'tab' ? '\t' : name === 'br' ? '\n' : element.textContent || ''
        if (change && by) {
          const author = attr(by, 'author') || '审阅人'
          if (!span || span.author !== author) {
            span = { from: base.length, before: '', after: '', author, time: date(attr(by, 'date')) }
            edits.push(span)
          }
          if (change === 'del') span.before += value
          else span.after += value
        } else span = undefined
        if (change !== 'ins') {
          if (value.length && active.size) for (const id of active) ranges.get(id)!.text += value
          base += value
        }
      } else for (const child of Array.from(element.children)) walk(child, change, by)
    }
    walk(paragraph)
    for (const id of active) ranges.get(id)!.text += '\n'
    for (const r of begins) ranges.get(r.id)!.context = { text: base, offset: r.offset }
    for (const edit of edits) {
      if (edit.before === edit.after) continue
      drafts.push({
        author: edit.author,
        created: edit.time,
        message: edit.before ? (edit.after ? 'Word 文字替换' : 'Word 删除建议') : 'Word 插入建议',
        origin: 'tracked',
        status: 'open',
        replies: [],
        original: edit.before,
        target: edit.before,
        suggestion: edit.after,
        context: { text: base, offset: edit.from },
      })
    }
    if (drafts.length > maxThreads) throw new Error('修订条目过多，请按章节导入。')
  }
  // Import the original reading, while carrying every supported edit as an unaccepted proposal.
  for (const run of words(body, 'ins')) run.remove()
  for (const run of words(body, 'del')) {
    for (const removed of words(run, 'delText')) {
      const replacement = body.createElementNS(word, 'w:t')
      replacement.textContent = removed.textContent
      removed.replaceWith(replacement)
    }
    run.replaceWith(...Array.from(run.childNodes))
  }
  return { drafts, ranges }
}

function readThreads(
  raw: Uint8Array | undefined,
  extended: Uint8Array | undefined,
  ranges: Map<string, Range>,
) {
  if (!raw) return []
  const doc = parseXml(raw)
  const details = new Map<string, Element>()
  if (extended) {
    const data = parseXml(extended)
    for (const entry of Array.from(data.getElementsByTagNameNS('*', 'commentEx'))) {
      const id = xmlAttr(entry, 'paraId')
      if (id) details.set(id, entry)
    }
  }
  const drafts: ThreadDraft[] = []
  const owners = new Map<string, ThreadDraft>()
  for (const item of words(doc, 'comment')) {
    const fields = words(item, 'p')
    const parts = fields.map(plain)
    const author = attr(item, 'author') || '审阅人'
    const created = date(attr(item, 'date'))
    const para = fields.at(-1)
    const identity = para && xmlAttr(para, 'paraId')
    const extra = identity ? details.get(identity) : undefined
    const parent = extra ? owners.get(xmlAttr(extra, 'paraIdParent') || '') : undefined
    if (parent) {
      parent.replies.push({ author, created, text: parts.join('\n') })
      if (identity) owners.set(identity, parent)
      continue
    }
    const range = ranges.get(attr(item, 'id'))
    const target = range?.text.replace(/\n$/, '') || ''
    let status: ReviewThread['status'] =
      extra && ['1', 'true'].includes(xmlAttr(extra, 'done') || '') ? 'resolved' : 'open'
    let suggestion: string | undefined,
      original = target
    const end = parts.at(-1)
    if (parts.length > 1 && end?.startsWith('处理状态　')) {
      const match = Object.entries(statuses).find(([, label]) => label === end.slice(5))
      if (match) {
        status = match[0] as ReviewThread['status']
        parts.pop()
        if (parts.length > 1 && parts.at(-1)?.startsWith('批注时原文　')) original = parts.pop()!.slice(6)
        if (parts.length > 1 && parts.at(-1)?.startsWith('建议修改　')) {
          suggestion = parts.pop()!.slice(5)
          if (suggestion === '〔删除选区〕') suggestion = ''
        }
      }
    }
    const proposal: ThreadDraft = {
      target,
      context: range?.context,
      original,
      author,
      created,
      origin: 'word',
      suggestion,
      status,
      message: parts.join('\n'),
      appliedFrom: status === 'accepted' ? original : undefined,
      replies: [],
    }
    if (identity) owners.set(identity, proposal)
    drafts.push(proposal)
  }
  return drafts
}

export function reviewFromWord(threads: ThreadDraft[], text: string): PaperReview | undefined {
  if (!threads.length) return
  if (threads.length > maxThreads) throw new Error('批注与修订超过 ' + maxThreads + ' 条，请按章节导入。')
  const linked = threads.map(({ target, context, ...data }): ReviewThread => {
    const offset = context?.offset ?? 0
    const first = context?.text ? text.indexOf(context.text) : -1
    const unique = first >= 0 && text.indexOf(context!.text, first + 1) < 0
    const exact = unique && text.slice(first + offset, first + offset + target.length) === target
    const anchor = exact
      ? anchorAt(text, first + offset, target.length)
      : locateQuote(
          text,
          target,
          context?.text.slice(Math.max(0, offset - 28), offset),
          context?.text.slice(offset + target.length, offset + target.length + 28),
        )
    return { ...data, anchor, id: uid() }
  })
  return {
    threads: linked,
    versions: text.length <= maxHistory ? [{ id: uid(), created: Date.now(), name: '导入原稿', text }] : [],
  }
}

export function prepareIncomingWord(bytes: Uint8Array) {
  const names = [
    'word/document.xml',
    'word/comments.xml',
    'word/commentsExtended.xml',
    'word/footnotes.xml',
  ]
  const parts = unzipSync(bytes, { filter: (f) => names.includes(f.name) })
  const raw = parts[names[0]]
  if (!raw) throw new Error('Word 文档没有可读取的正文。')
  const doc = parseXml(raw)
  const hasTitle = words(doc, 'pStyle').some((style) => attr(style, 'val') === 'Title')
  const math = mathToText(doc)
  const notes = footnotes(doc, parts[names[3]])
  const edited = words(doc, 'ins').length + words(doc, 'del').length
  const hasComments = words(doc, 'commentReference').length || words(doc, 'commentRangeStart').length
  const { drafts, ranges } =
    edited || hasComments ? readEdits(doc) : { drafts: [], ranges: new Map<string, Range>() }
  const threads = [...readThreads(parts[names[1]], parts[names[2]], ranges), ...drafts]
  if (!math && !notes.length && !edited) return { bytes, threads, notes, hasTitle }
  const all = unzipSync(bytes)
  all[names[0]] = serialize(doc)
  return { bytes: zipSync(all, { level: 0 }), threads, notes, hasTitle }
}
