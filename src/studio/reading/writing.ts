import { blankPaper, type CitationStyle, type Paper, type Source, type Workbook } from '../model'
import { citationTokens, compileCitations, findDoi } from '../research/citations'
import { location, roles, type Clip, type Study } from './model'
import { publicSource, signature, type Audit, type Proof } from './verify'
import { literal, quoteBlock } from './markup'

export interface OutputOptions {
  quotes: boolean
  personal: boolean
  style: CitationStyle
}
export interface Row {
  number: string
  item: Clip
  state: Proof
  text: string
  opinion: string
  marker?: string
  citation?: string
  key?: string
}
export interface Section {
  title: string
  thought: string
  rows: Row[]
}
export interface Composition {
  title: string
  style: CitationStyle
  sections: Section[]
  sources: Source[]
  bibliography: string[]
  count: number
  verified: number
  cited: number
  writable: boolean
}
const cleanLocator = (v: string) => v.replace(/[\[\]`\r\n]/g, ' ').trim()
const doiOf = (source: Source) => findDoi(source.doi || '').toLowerCase()

/** Do not silently drop illegal XML characters from a quotation or produce a broken Office file. */
export function ensureOfficeText(value: string) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(value))
    throw new Error('材料中有无法写入 Office 文件的特殊字符，请缩小选取范围，核对原件后重试。')
}

function binder(base?: Paper) {
  const sources = (base?.references ?? []).map((entry) => ({ ...entry }))
  const reserved = new Set(sources.map((s) => s.key))
  if (base) for (const hit of base.text.matchAll(citationTokens())) if (hit[1]) reserved.add(hit[1])
  function bind(record: Source, row: Row) {
    const same = signature(record)
    const doi = doiOf(record)
    if (doi && sources.some((s) => doiOf(s) === doi && signature(s) !== same))
      throw new Error('原文稿中存在相同 DOI 但字段不同的题录。请先核对，或改为新建研读文稿。')
    let item = sources.find((s) => /^[\w:.-]+$/.test(s.key) && signature(s) === same)
    if (!item) {
      const stem =
        record.key
          .replace(/[^\w:.-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 72) || 'reading'
      let key = stem
      for (let n = 2; reserved.has(key); n++) key = stem + '-' + n
      reserved.add(key)
      item = { ...publicSource(record), key }
      sources.push(item)
    }
    const links = [...(item.readings ?? [])]
    const index = links.findIndex((r) => r.page === row.item.page && r.documentId === row.item.file)
    const previous = index >= 0 ? links[index] : undefined
    const anchors = [...(previous?.anchors ?? [])]
    const quote = row.item.quote!
    if (
      !anchors.some(
        (a) =>
          a.fileStamp === row.item.stamp &&
          a.pageStamp === quote.pageStamp &&
          a.offset === quote.at &&
          a.length === quote.text.length &&
          a.layer === quote.layer,
      )
    ) {
      anchors.push({
        offset: quote.at,
        length: quote.text.length,
        layer: quote.layer,
        fileStamp: row.item.stamp,
        pageStamp: quote.pageStamp,
      })
    }
    links[index < 0 ? links.length : index] = {
      documentId: row.item.file,
      page: row.item.page,
      title: row.state.title,
      anchors,
    }
    item.readings = links
    row.key = item.key
    row.marker = `[@${item.key}, ${cleanLocator(location(row.item))}]`
  }
  return { sources, bind }
}

/** Materialize only verified quotations. A personal idea never receives its own citation,
 * and an absent title is never reconstructed from a filename or a DOI. */
export function compose(
  study: Study,
  items: Clip[],
  audit: Audit,
  options: OutputOptions,
  base?: Paper,
): Composition {
  const files = new Map(study.files.map((file) => [file.id, file]))
  const { sources, bind } = binder(base)
  const markers: Row[] = []
  const style = base?.citationStyle ?? options.style
  let count = 0,
    verified = 0,
    writable = false
  const sections: Section[] = []
  for (const topic of study.topics) {
    const rows: Row[] = []
    // A partial selection must not accidentally carry a synthesis based on unrelated clips.
    const thought = options.personal && items.length === study.clips.length ? topic.thought.trim() : ''
    for (const item of items) {
      if (item.topic !== topic.id) continue
      const state = audit.get(item.id)
      if (!state) throw new Error('笔记范围已改变，请重新回查。')
      const text = options.quotes && state.verified && item.quote?.checked ? item.quote.text : ''
      const opinion = options.personal ? item.note.trim() : ''
      const row: Row = { number: 'E' + String(++count).padStart(3, '0'), item, state, text, opinion }
      if (text) verified++
      const source = files.get(item.file)?.record?.source
      if (text && state.cite && source?.title.trim() && source.flag !== 'withdrawn') {
        bind(source, row)
        markers.push(row)
      }
      if (text || opinion) writable = true
      rows.push(row)
    }
    if (thought) writable = true
    if (rows.length || thought) sections.push({ title: topic.title, thought, rows })
  }
  const compiled = compileCitations(markers.map((row) => row.marker).join('\n'), sources, style)
  const lines = compiled.body.split('\n')
  if (compiled.unresolved.length || (markers.length && lines.length !== markers.length))
    throw new Error('有题录无法排版，请核对题名与作者字段。')
  markers.forEach((row, i) => {
    row.citation = lines[i]
  })
  return {
    title: study.title + ' · 研读笔记',
    style,
    sections,
    sources,
    bibliography: compiled.references,
    count,
    verified,
    cited: markers.length,
    writable,
  }
}

export function labelOf(row: Row) {
  const source = row.item.quote?.layer === 'ocr' ? 'OCR 摘录' : '原文摘录'
  return (
    `${row.number} · ${roles[row.item.role]} · ${row.state.title} · ${location(row.item)}` +
    (row.text ? ' · ' + source : row.opinion ? ' · 个人记录' : ' · 仅列来源与状态')
  )
}
export function evidenceOf(row: Row) {
  return row.marker
    ? '原句与题录已核对'
    : row.text
      ? '仅原句已核对'
      : row.item.quote || row.item.unplaced
        ? '原句待核对'
        : '无原句 · 个人记录'
}

export function paperOf(data: Composition, base?: Paper): Paper {
  if (!data.writable) throw new Error('没有可写入的内容。请先核对原句，或勾选包含个人观点。')
  const parts = [(base ? '## ' : '# ') + literal(data.title)]
  for (const section of data.sections) {
    const output = section.rows.filter((row) => row.text || row.opinion)
    if (!output.length && !section.thought) continue
    parts.push((base ? '### ' : '## ') + literal(section.title))
    if (section.thought) parts.push('**我的归纳**　' + literal(section.thought))
    for (const row of output) {
      parts.push('**材料**　' + literal(labelOf(row)))
      if (row.text) {
        parts.push(quoteBlock(row.text))
        parts.push(row.marker ? '原句出处　' + row.marker : '本机原页已核对，未生成正式引文。')
      }
      if (row.opinion) parts.push('**我的观点**　' + literal(row.opinion))
    }
  }
  const addition = parts.join('\n\n')
  const existing = base?.text ?? ''
  if (existing.split('\n').filter((l) => l.trim().startsWith('```')).length % 2)
    throw new Error('原文稿有未闭合的代码块。请先处理，或改为新建研读文稿。')
  const tail = existing.match(/(^|\n)#{1,6}[ \t]+(?:参考文献|references)[ \t]*\s*$/i)
  const where = tail?.index ?? existing.length
  const text = [existing.slice(0, where).trimEnd(), addition, existing.slice(where).trimStart()]
    .filter(Boolean)
    .join('\n\n')
  const paper = {
    ...(base ?? blankPaper('', 'paper')),
    text,
    references: data.sources,
    citationStyle: data.style,
  }
  if (base) delete paper.review
  return paper
}

export function tableRows(data: Composition, evidence = false): [string, string[][]][] {
  const entries = [
    [
      '编号',
      '主题',
      '用途',
      'PDF 文件',
      'PDF 页序',
      '印刷页码',
      '文字来源',
      '原文摘录',
      '个人观点',
      '原页回查',
      '题录回查',
      '引用键',
      '原句出处',
      ...(evidence ? ['出处核对等级'] : []),
    ],
  ]
  const topics = [['主题', '笔记条数', '输出原句', '正式引文', '我的归纳']]
  const references = [['引用键', '题名', '作者', '年份', '来源', 'DOI', '原始链接', '题录来源']]
  const review = [['编号', 'PDF 文件', '位置', '原页状态', '题录状态']]
  const cited = new Set<string>()
  for (const section of data.sections) {
    const { rows } = section
    topics.push([
      section.title,
      String(rows.length),
      String(rows.filter((r) => r.text).length),
      String(rows.filter((r) => r.marker).length),
      section.thought,
    ])
    for (const row of rows) {
      const { item, state } = row
      const layer = item.quote
        ? item.quote.layer === 'ocr'
          ? 'OCR 文字'
          : 'PDF 文字'
        : item.unplaced
          ? '未定位摘录'
          : item.region
            ? '框选区域'
            : '仅笔记'
      entries.push([
        row.number,
        section.title,
        roles[item.role],
        state.title,
        String(item.page),
        item.printed,
        layer,
        row.text,
        row.opinion,
        state.quoteStatus,
        state.recordStatus,
        row.key ?? '',
        row.citation ?? '',
        ...(evidence ? [evidenceOf(row)] : []),
      ])
      if (row.key) cited.add(row.key)
      if (!state.cite)
        review.push([row.number, state.title, location(item), state.quoteStatus, state.recordStatus])
    }
  }
  for (const record of data.sources)
    if (cited.has(record.key))
      references.push([
        record.key,
        record.title,
        record.authors.join('、'),
        record.year ?? '',
        record.publication || record.publisher || '',
        record.doi ?? '',
        record.url ?? '',
        record.provenance === 'local' ? '本地录入' : record.provenance,
      ])
  return [
    ['研读笔记', entries],
    ['主题归纳', topics],
    ['引文题录', references],
    ['回查提示', review],
  ]
}

export function workbookOf(data: Composition): Workbook {
  const cell = (text: string) => (/^\s*[=+\-@']|^0\d/.test(text) ? "'" + text : text)
  return {
    kind: 'sheet',
    active: 0,
    sheets: tableRows(data).map(([name, lines]) => ({
      name,
      rows: lines.map((line) => line.map(cell)),
    })),
  }
}
