import { unzipSync, zipSync, type Unzipped } from 'fflate'
import { attr, math, parseXml, serialize, word, words, xmlSpace } from '../word-xml'
import { contains, replacementProblem, spans, type Area, type Paragraph } from './checks'

const content = /^word\/(?:document|footnotes|endnotes|footer\d+)\.xml$/
const removed =
  /^(?:docProps\/|customXml\/|word\/(?:_rels\/)?(?:header\d*|comments\w*|people|authors)\.xml(?:\.rels)?$)/i
const relation = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const metadata =
  /\/(?:core-properties|extended-properties|custom-properties|header|comments\w*|people|authors|hyperlink)$/i
const forbidden = new Set([
  'headerReference',
  'docVars',
  'commentReference',
  'commentRangeStart',
  'commentRangeEnd',
  'del',
  'delText',
  'ins',
  'moveFrom',
  'moveTo',
  'trackRevisions',
  'vanish',
  'webHidden',
  'altChunk',
  'object',
])
const unsafe = () => new Error('Word 副本含无法确认的附加内容，未交给系统保存。请核对原文后重试。')

const tags = (xml: Document | Element, local: string) => Array.from(xml.getElementsByTagNameNS('*', local))
function drop(node: Element) {
  node.parentNode?.removeChild(node)
}
function under(node: Element, local: string) {
  for (let p = node.parentNode; p; p = p.parentNode) {
    if (p.nodeType === 1 && (p as Element).namespaceURI === word && (p as Element).localName === local)
      return true
  }
  return false
}

function paragraphs(xml: Document, part: string, visit: (row: Paragraph, runs: Element[]) => void) {
  let picture = false
  const numbers = new Map<Area, number>()
  for (const [i, p] of words(xml, 'p').entries()) {
    const caption = picture
    picture = !!words(p, 'drawing').length
    const nodes = tags(p, 't').filter((e) => e.namespaceURI === word || e.namespaceURI === math)
    const text = nodes.map((node) => node.textContent || '').join('')
    if (!text.trim()) continue
    const area: Area = part.includes('footnotes')
      ? '脚注'
      : part.includes('endnotes')
        ? '尾注'
        : part.includes('footer')
          ? '页脚'
          : under(p, 'sdt')
            ? '目录'
            : under(p, 'tbl')
              ? '表格'
              : words(p, 'ind').some((e) => attr(e, 'hanging'))
                ? '参考文献'
                : words(p, 'pStyle').some((e) => /^(?:Title|Heading)/.test(attr(e, 'val')))
                  ? '标题'
                  : caption || text.includes('〔插图已移除〕')
                    ? '图注'
                    : '正文'
    const number = (numbers.get(area) ?? 0) + 1
    numbers.set(area, number)
    visit({ id: part + ':' + i, area, number, text }, nodes)
  }
}

function external(link: Element) {
  return link.getAttribute('TargetMode') === 'External' || metadata.test(link.getAttribute('Type') ?? '')
}

/** Input is exclusively a new prepareWord result. Imported Office ZIPs are never copied. */
export function cleanPackage(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const rows: Paragraph[] = []
  let links = 0
  for (const [path, data] of Object.entries(files)) {
    if (removed.test(path)) {
      delete files[path]
      continue
    }
    if (path === '[Content_Types].xml' || path.endsWith('.rels')) {
      const xml = parseXml(data)
      for (const item of tags(xml, 'Override')) {
        if (removed.test((item.getAttribute('PartName') ?? '').replace(/^\//, ''))) drop(item)
      }
      for (const item of tags(xml, 'Relationship')) if (external(item)) drop(item)
      files[path] = serialize(xml)
      continue
    }
    if (!content.test(path)) continue
    const xml = parseXml(data)
    words(xml, 'headerReference').forEach(drop)
    // Only flatten external links. Internal TOC anchors and automatically generated page fields stay intact.
    for (const link of words(xml, 'hyperlink')) {
      const parent = link.parentNode
      if (!parent || !link.getAttributeNS(relation, 'id')) continue
      for (const style of words(link, 'rStyle')) if (attr(style, 'val') === 'Hyperlink') drop(style)
      while (link.firstChild) parent.insertBefore(link.firstChild, link)
      drop(link)
      links++
    }
    for (const el of [...tags(xml, 'docPr'), ...tags(xml, 'cNvPr')]) {
      el.removeAttribute('descr')
      el.removeAttribute('title')
      el.setAttribute('name', '')
    }
    paragraphs(xml, path, (row) => rows.push(row))
    files[path] = serialize(xml)
  }
  if (!rows.length) throw new Error('没有可检查的文字，请先检查文稿正文。')
  return { files, rows, links }
}

function rewrite(nodes: Element[], edits: ReturnType<typeof spans>, value: string) {
  let start = 0,
    cursor = 0
  for (const node of nodes) {
    const original = node.textContent || ''
    const end = start + original.length
    while (cursor < edits.length && edits[cursor].end <= start) cursor++
    let offset = 0,
      next = ''
    for (let j = cursor; j < edits.length && edits[j].start < end; j++) {
      const edit = edits[j]
      if (edit.start >= start) {
        next += original.slice(offset, edit.start - start) + value
      }
      offset = Math.min(original.length, edit.end - start)
    }
    if (offset) {
      node.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
      node.textContent = next + original.slice(offset)
    }
    start = end
  }
}

export interface Copy {
  bytes: Uint8Array
  count: number
  changed: Paragraph[]
  figures: number
  filename: string
}

/** Inspect the final ZIP after serialization, not the source string or the temporary DOM. */
function verify(
  bytes: Uint8Array,
  keys: Set<string>,
  flexible: boolean,
  images: boolean,
  changed: Set<string>,
) {
  const parts = unzipSync(bytes)
  const preview: Paragraph[] = []
  let figures = 0
  if (
    !parts['word/document.xml'] ||
    !parts['_rels/.rels'] ||
    !parts['word/_rels/document.xml.rels'] ||
    !parts['[Content_Types].xml']
  )
    throw unsafe()
  for (const [path, data] of Object.entries(parts)) {
    if (removed.test(path) || /(?:embeddings|vbaProject|activeX|customXml)/i.test(path)) throw unsafe()
    if (path.startsWith('word/media/')) {
      if (!images || !/^word\/media\/image\d+\.(?:png|jpe?g)$/i.test(path)) throw unsafe()
      figures++
    }
    if (path.endsWith('.rels') || path === '[Content_Types].xml') {
      const xml = parseXml(data)
      for (const item of tags(xml, 'Relationship')) {
        const target = item.getAttribute('Target') || ''
        const base = path === '_rels/.rels' ? '' : 'word/'
        if (external(item) || !parts[base + target]) throw unsafe()
      }
      for (const item of tags(xml, 'Override')) {
        if (!parts[(item.getAttribute('PartName') || '').replace(/^\//, '')]) throw unsafe()
      }
      continue
    }
    if (!content.test(path) && path !== 'word/settings.xml') continue
    const xml = parseXml(data)
    for (const node of tags(xml, '*')) {
      if (node.namespaceURI === word && (forbidden.has(node.localName) || attr(node, 'author')))
        throw unsafe()
      if (node.localName === 'hyperlink' && node.getAttributeNS(relation, 'id')) throw unsafe()
      if (node.localName === 'instrText' && !/^\s*(?:TOC|PAGEREF|PAGE)\b/i.test(node.textContent ?? ''))
        throw unsafe()
      if (
        node.localName === 'fldSimple' &&
        !/^SEQ (?:Figure|Table) \\\* ARABIC(?: \\r 1)?$/.test(attr(node, 'instr'))
      )
        throw unsafe()
      if (
        (node.localName === 'docPr' || node.localName === 'cNvPr') &&
        ['descr', 'title', 'name'].some((key) => !!node.getAttribute(key))
      )
        throw unsafe()
    }
    paragraphs(xml, path, (row) => {
      if (contains(row.text, keys, flexible))
        throw new Error(`${row.area}仍有勾选的文字，未导出。请调整替换词后重试。`)
      if (changed.has(row.id)) preview.push(row)
    })
  }
  if (preview.length !== changed.size) throw unsafe()
  return { preview, figures }
}

export function finish(
  files: Unzipped,
  keys: Set<string>,
  flexible: boolean,
  images: boolean,
  replacement: string,
): Copy {
  const reason = replacementProblem(replacement, keys, flexible)
  if (reason) throw new Error(reason)
  const out = { ...files }
  const changed = new Set<string>()
  let count = 0
  for (const [part, data] of Object.entries(out)) {
    if (!content.test(part) || !keys.size) continue
    const xml = parseXml(data)
    paragraphs(xml, part, (row, runs) => {
      const edits = spans(row.text, keys, flexible)
      if (!edits.length) return
      rewrite(runs, edits, replacement.trim())
      count += edits.length
      changed.add(row.id)
    })
    out[part] = serialize(xml)
  }
  const bytes = zipSync(out, { level: 1, mtime: new Date(1980, 0, 1) })
  const { preview, figures } = verify(bytes, keys, flexible, images, changed)
  const filename = ['送审副本', 'Review', '稿件'].find((s) => !contains(s, keys, flexible))
  if (!filename) throw new Error('检查词同时匹配了全部通用文件名，请调整检查词。')
  return { bytes, changed: preview, count, figures, filename }
}
