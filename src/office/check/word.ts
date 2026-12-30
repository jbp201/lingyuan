import type { Paper } from '../../studio/model'
import { prepareWord } from '../../studio/documents/docx-export'
import { inspectPaper, layoutOf } from '../../studio/documents/layout'
import { typeset } from '../../studio/documents/typesetting'
import {
  fenceAt,
  closesFence,
  tableAt,
  continuesTable,
  pictureLine,
} from '../../studio/documents/thesis/plan'
import { compileCitations } from '../../studio/research/citations'
import { splitTableRow } from '../../studio/sheets/delimited'
import {
  all,
  attribute,
  child,
  children,
  first,
  Invalid,
  normalized,
  Package,
  textRuns,
  type Checkpoint,
} from './parts'
import { Findings, linesOf } from './report'

type WordOutput = Awaited<ReturnType<typeof prepareWord>>
const simple = (value: string) => !!value.trim() && !/[*~`\[\]\uE000\uE001]/u.test(value)
const known: Record<string, Parameters<Findings['flag']>[0]> = {
  标题层级跳跃: 'outline',
  检查分节与标题: 'outline',
  检查占位文字: 'placeholder',
  发现重复段落: 'repeated',
  请检查连续标点: 'punctuation',
  代码块未闭合: 'code',
  独立公式未闭合: 'markup',
  缺少引文来源: 'citation',
  题录字段缺失: 'citation',
  需要回原文复核: 'citation',
  来源尚未联网核对: 'citation',
}

export async function inspectWord(title: string, paper: Paper, out: Findings, step: Checkpoint) {
  const { offsetAt, lineAt } = linesOf(paper.text)
  for (const issue of inspectPaper(paper)) {
    const code = Object.hasOwn(known, issue.title) ? known[issue.title] : 'markup'
    out.flag(code, offsetAt(issue.at, issue.length))
  }
  await step()
  const doc = await prepareWord(title, paper)
  out.bytes = doc.bytes.byteLength
  for (const notice of doc.warnings)
    out.flag(/脚注/.test(notice.reason) ? 'footnote' : 'markup', lineAt(notice.line))
  await step()
  await readWord(paper, doc, out, step)
}

/** Section dimensions are twips, inline image extents are EMU. Verify
 * explicit sizes only. Flowing paragraphs do not establish a page count. */
function measureSections(body: Element) {
  const overflow = new Set<Element>()
  let pending: Element[] = []
  for (const block of body.children) {
    pending.push(block)
    const spec = block.localName === 'sectPr' ? block : child(child(block, 'pPr'), 'sectPr')
    if (!spec) continue
    const size = child(spec, 'pgSz'),
      margins = child(spec, 'pgMar')
    const w =
      Number(attribute(size, 'w')) -
      Number(attribute(margins, 'left')) -
      Number(attribute(margins, 'right'))
    const h =
      Number(attribute(size, 'h')) -
      Number(attribute(margins, 'top')) -
      Number(attribute(margins, 'bottom'))
    if (w > 0 && h > 0) {
      for (const item of pending) {
        if (item.localName === 'tbl') {
          const width = child(child(item, 'tblPr'), 'tblW')
          if (attribute(width, 'type') === 'dxa' && Number(attribute(width, 'w')) > w + 2)
            overflow.add(item)
        }
        for (const drawing of all(item, 'inline')) {
          const ext = child(drawing, 'extent')
          if (Number(attribute(ext, 'cx')) > w * 635 + 635 || Number(attribute(ext, 'cy')) > h * 635 + 635)
            for (const pic of all(drawing, 'blip')) overflow.add(pic)
        }
      }
    }
    pending = []
  }
  return overflow
}

function countFields(root: Document | Element, pattern: RegExp) {
  const complex = all(root, 'instrText').filter((node) => pattern.test(node.textContent ?? '')).length
  const simple = all(root, 'fldSimple').filter((node) =>
    pattern.test(attribute(node, 'instr') ?? ''),
  ).length
  return complex + simple
}

export async function readWord(paper: Paper, doc: WordOutput, out: Findings, step: Checkpoint) {
  const pkg = new Package(doc.bytes)
  const path = 'word/document.xml',
    root = pkg.main(path)
  const body = first(root, 'body')
  if (!body) throw new Invalid()
  const { lineAt } = linesOf(paper.text)
  const sections = all(body, 'sectPr').length,
    tables = all(body, 'tbl'),
    pictures = all(body, 'blip')
  const pages = all(body, 'br').filter((x) => attribute(x, 'type') === 'page').length
  const notes = pkg.has('word/footnotes.xml') ? pkg.xml('word/footnotes.xml') : undefined
  const noteIds = new Set(
    notes
      ? all(notes, 'footnote')
          .map((el) => attribute(el, 'id'))
          .filter((id) => id && Number(id) > 0)
      : [],
  )
  const calls = all(body, 'footnoteReference')
  const math = all(body, 'oMath').length + (notes ? all(notes, 'oMath').length : 0)
  const links = pkg.links(path)
  const paragraphs = new Map<string, number>()
  for (const p of children(body, 'p')) {
    const plain = normalized(textRuns(p))
    if (plain) paragraphs.set(plain, (paragraphs.get(plain) ?? 0) + 1)
  }
  const layout = layoutOf(paper)
  const expectedSections = doc.plan?.sections ?? (layout.cover ? 2 : 1)
  const contents = countFields(body, /^\s*TOC\b/i)
  if (layout.contents && !contents) out.flag('contents')
  const footers = new Set(
    all(body, 'footerReference').map((node) => links.get(attribute(node, 'id') ?? '')),
  )
  let pageNumbers = 0
  for (const footer of footers) {
    if (!footer || !pkg.has(footer)) {
      out.flag('relationship')
      continue
    }
    pageNumbers += countFields(pkg.xml(footer), /^\s*PAGE\b/i)
  }
  if (paper.pageNumbers && !pageNumbers) out.flag('pageNumbers')
  if (sections !== expectedSections) out.flag('count')
  if (!paragraphs.size && !pictures.length && !tables.length && !math) out.flag('empty')
  if (doc.converted > math) out.flag('missing')
  const citedNotes = new Set(calls.map((n) => attribute(n, 'id')))
  const overflow = measureSections(body)
  await step()
  const citations = compileCitations(paper.text, paper.references, paper.citationStyle)
  const source = typeset(citations.body),
    lines = source.text.split('\n')
  if (
    noteIds.size !== doc.footnoteCount ||
    noteIds.size !== citedNotes.size ||
    calls.some((n) => !noteIds.has(attribute(n, 'id')))
  ) {
    const at = lines.findIndex((line) =>
      source.split(line).some((part) => {
        const call = source.calls.get(part)
        return call && (!noteIds.has(String(call.number)) || !citedNotes.has(String(call.number)))
      }),
    )
    out.flag('relationship', at >= 0 ? lineAt(source.sourceLines[at] ?? at + 1) : undefined)
  }
  let embedded = 0
  function checkPicture(pic: Element, number?: number) {
    const where = number ? lineAt(number) : undefined
    const id = attribute(pic, 'embed'),
      image = id && links.get(id)
    if (!image || !image.startsWith('word/media/') || !pkg.has(image)) out.flag('relationship', where)
    else embedded++
    if (overflow.has(pic)) out.flag('outside', where)
  }
  let code = '',
    image = 0,
    table = 0,
    verified = 0
  const consume = (text: string, line?: number) => {
    const key = normalized(text),
      count = paragraphs.get(key) ?? 0
    if (!count) out.flag('missing', line ? lineAt(line) : undefined)
    else {
      paragraphs.set(key, count - 1)
      verified++
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (i % 60 === 0) await step()
    const line = lines[i],
      s = line.trim(),
      number = source.sourceLines[i] ?? i + 1
    if (code) {
      if (closesFence(line, code)) code = ''
      continue
    }
    code = fenceAt(line)
    if (code || !s) continue
    const head = s.match(/^#{1,6}\s+(.+)$/)
    if (head) {
      if (!layout.thesis && simple(head[1])) consume(head[1], number)
      continue
    }
    const picture = pictureLine(s)
    if (picture) {
      if (paper.figures?.[picture[2]]) {
        const pic = pictures[image++]
        if (!pic) out.flag('missing', lineAt(number))
        else checkPicture(pic, number)
      } else out.flag('picture', lineAt(number))
      continue
    }
    if (/!\[[^\]]*\]\([^)]+\)/.test(s)) out.flag('picture', lineAt(number))
    if (tableAt(s, lines[i + 1])) {
      const start = i
      const expected = [splitTableRow(s)]
      i++
      while (continuesTable(lines[i + 1])) expected.push(splitTableRow(lines[++i]))
      const actual = tables[table++],
        rows = actual ? children(actual, 'tr') : []
      if (overflow.has(actual)) out.flag('outside', lineAt(number))
      const width = Math.max(...expected.map((row) => row.length))
      if (rows.length !== expected.length) out.flag('grid', lineAt(number))
      for (const [r, row] of rows.entries()) {
        const cells = children(row, 'tc'),
          raw = expected[r]
        const where = lineAt(r ? (source.sourceLines[start + r + 1] ?? number) : number)
        if (!raw || cells.length !== width) {
          out.flag('grid', where)
          continue
        }
        for (const [x, cell] of cells.entries()) {
          const v = raw[x] ?? ''
          if (!simple(v)) continue
          const value = children(cell, 'p').map(textRuns).join('\n')
          if (normalized(v) !== normalized(value)) out.flag('changed', where)
        }
      }
      continue
    }
    // Only compare literal paragraphs that have no formatting or structural
    // substitutions. Do not guess the visible prefixes of native lists.
    if (simple(s) && !/^(?:>|[-+•]\s+|\d+[.)、]|---$|<!--|表题[:：]|图题[:：])/.test(s)) consume(s, number)
  }
  for (const reference of citations.references) consume(reference)
  for (const pic of pictures.slice(image)) checkPicture(pic)
  if (table < tables.length) out.flag('count')
  out.count('分节', sections)
  if (layout.contents || contents) out.count('目录域', contents)
  if (paper.pageNumbers || pageNumbers) out.count('页码域', pageNumbers)
  out.count('直接核对段落', verified)
  out.count('原生表格', tables.length)
  out.count('嵌入图片', embedded)
  out.count('原生公式', math)
  out.count('脚注', noteIds.size)
  if (pages) out.count('分页符', pages)
}
