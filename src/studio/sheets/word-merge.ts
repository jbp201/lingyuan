import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { checkZip } from '../ingest'

const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const xmlNs = 'http://www.w3.org/XML/1998/namespace'
const marker = /\{\{\s*([^{}\n]+?)\s*\}\}/g
const parts = /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/

export function fieldKeys(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(marker), (hit) => hit[1])))
}

export function fillText(text: string, record: Map<string, string>): string {
  return text.replace(marker, (original, key) => record.get(key) ?? original)
}

function fragment(bytes: Uint8Array): XMLDocument {
  const text = strFromU8(bytes)
  if (/<!DOCTYPE/i.test(text)) throw new Error('模板包含无法解析的实体声明。')
  const parsed = new DOMParser().parseFromString(text, 'application/xml')
  if (parsed.querySelector('parsererror')) throw new Error('无法读取这个 Word 模板的内容。')
  return parsed
}

function paragraphText(element: Element): Element[] {
  return Array.from(element.getElementsByTagNameNS(ns, 't')).filter((node) => {
    let parent = node.parentElement
    while (parent && parent !== element) {
      if (parent.namespaceURI === ns && parent.localName === 'p') return false
      parent = parent.parentElement
    }
    return Boolean(parent)
  })
}

/** Word can split one placeholder into several differently formatted runs. Work backwards
 * in the original character offsets so a replacement never becomes another placeholder. */
function replaceParagraph(paragraph: Element, record: Map<string, string>) {
  const nodes = paragraphText(paragraph)
  const text = nodes.map((n) => n.textContent || '').join('')
  if (!text.includes('{{')) return
  let offset = 0
  const slots = nodes.map((node) => {
    const begin = offset
    offset += (node.textContent || '').length
    return { node, begin, end: offset }
  })
  const modified = new Set<Element>()
  for (const token of [...text.matchAll(marker)].reverse()) {
    const from = token.index!
    const end = from + token[0].length
    const replacement = record.get(token[1])
    if (replacement === undefined) throw new Error('模板中的字段无法匹配：' + token[1])
    let first = true
    for (const slot of slots) {
      if (slot.end <= from || slot.begin >= end) continue
      const before = slot.node.textContent ?? ''
      const left = before.slice(0, Math.max(0, from - slot.begin))
      const tail = slot.end > end ? before.slice(end - slot.begin) : ''
      const value = first ? replacement.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') : ''
      slot.node.textContent = left + value + tail
      modified.add(slot.node)
      first = false
    }
  }
  for (const node of modified) {
    node.setAttributeNS(xmlNs, 'xml:space', 'preserve')
    const segments = (node.textContent ?? '').split(/\r?\n/)
    if (segments.length < 2) continue
    node.textContent = segments.shift() ?? ''
    const after = node.nextSibling
    for (const line of segments) {
      const br = node.ownerDocument.createElementNS(ns, 'w:br')
      const run = node.ownerDocument.createElementNS(ns, 'w:t')
      run.setAttributeNS(xmlNs, 'xml:space', 'preserve')
      run.textContent = line
      node.parentNode?.insertBefore(br, after)
      node.parentNode?.insertBefore(run, after)
    }
  }
}

export function prepareWordMerge(name: string, bytes: Uint8Array) {
  checkZip(bytes)
  const archive = unzipSync(bytes)
  if (!archive['word/document.xml']) throw new Error('请选择 DOCX 格式的 Word 模板。')
  if (Object.keys(archive).some((path) => /(?:vbaProject\.bin|\.exe$|\.dll$|\.\.[/\\])/i.test(path))) {
    throw new Error('请使用没有宏和可执行附件的 DOCX 模板。')
  }
  const files = Object.keys(archive).filter((path) => parts.test(path))
  const fragments = files.map((path) => {
    const xml = fragment(archive[path])
    const texts = Array.from(xml.getElementsByTagNameNS(ns, 'p'), (p) =>
      paragraphText(p)
        .map((n) => n.textContent)
        .join(''),
    ).filter(Boolean)
    return { path, xml, text: texts.join('\n') }
  })
  const preview = fragments.map((part) => part.text).join('\n\n')
  const keys = fieldKeys(preview)
  if (!keys.length)
    throw new Error('模板里没有 {{列名}} 占位符。请在正文、表格或页眉页脚中插入字段再导入。')
  const touched = fragments.filter((part) => part.text.includes('{{'))
  return {
    name,
    keys,
    preview,
    bytes: bytes.byteLength,
    render(record: Map<string, string>) {
      const next = { ...archive }
      for (const part of touched) {
        const xml = part.xml.cloneNode(true) as XMLDocument
        for (const p of Array.from(xml.getElementsByTagNameNS(ns, 'p'))) replaceParagraph(p, record)
        next[part.path] = strToU8(new XMLSerializer().serializeToString(xml))
      }
      return zipSync(next, { level: 3 })
    },
  }
}
