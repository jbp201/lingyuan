import { zipSync } from 'fflate'
import { word as ns, words, xmlSpace as xmlNs, serialize } from '../documents/word-xml'
import { openTemplate, type Story } from './merge-docx/package'

const marker = /\{\{\s*([^{}\n]+?)\s*\}\}/g
const placeholder = /(?<!\{)\{\{([^{}\t\r\n]{1,120})\}\}(?!\})/g

export function fieldKeys(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(marker), (hit) => hit[1])))
}

export function fillText(text: string, record: Map<string, string>): string {
  return text.replace(marker, (original, key) => record.get(key) ?? original)
}

// A change of font may split a marker. A tab, drawing, field or paragraph is
// a genuine boundary and cannot be silently removed to make a marker.
function groups(p: Element) {
  const results: Element[][] = []
  let group: Element[] = []
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      (node as Element).namespaceURI === ns && (node as Element).localName === 'p'
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    if (node.namespaceURI !== ns) continue
    if (node.localName === 't') group.push(node)
    else if (
      group.length &&
      /^(?:tab|br|cr|drawing|pict|fldChar|instrText|sym|footnoteReference|endnoteReference|noBreakHyphen|softHyphen)$/.test(
        node.localName,
      )
    ) {
      results.push(group)
      group = []
    }
  }
  if (group.length) results.push(group)
  return results
}
const plain = (nodes: Element[]) => nodes.map((n) => n.textContent ?? '').join('')
const unresolved = (text: string) => /\{\{|\}\}/.test(text)

function inspectStory(story: Story, fields: Map<string, number>) {
  const { xml, label } = story
  const problem = () =>
    Error(
      label +
        '有未闭合或不可替换的字段。请将每个 {{列名}} 写在一个普通段落或单元格内，勿跨行、跨控件或放入图片。',
    )
  let count = 0
  const all = plain(words(xml, 't'))
  if (/[{｛]｛|｛\{|[}｝]｝|｝\}/u.test(all))
    throw Error(label + '含全角花括号，请统一使用半角的 {{列名}}。')
  const paragraphs = words(xml, 'p')
  const texts = paragraphs
    .map((p) =>
      groups(p)
        .map((nodes) => {
          const text = plain(nodes)
          if (!unresolved(text)) return text
          if (unresolved(text.replace(placeholder, ''))) throw problem()
          for (const node of nodes) {
            for (let el: Element | null = node; el; el = el.parentElement) {
              if (el.namespaceURI === ns && /^(?:sdt|fldSimple|txbxContent|hyperlink)$/.test(el.localName))
                throw problem()
            }
          }
          for (const hit of text.matchAll(placeholder)) {
            const key = hit[1].trim()
            if (!key || /[\p{Cc}\p{Cf}]/u.test(key)) throw problem()
            fields.set(key, (fields.get(key) ?? 0) + 1)
            count++
          }
          return text
        })
        .join('\t'),
    )
    .filter(Boolean)
  if ((all.match(/\{\{/g)?.length ?? 0) !== count || (all.match(/\}\}/g)?.length ?? 0) !== count)
    throw problem()
  if (
    unresolved(plain(Array.from(xml.getElementsByTagNameNS('*', 't')).filter((n) => n.namespaceURI !== ns)))
  )
    throw problem()
  return { ...story, count, text: texts.join('\n') }
}

/** Word can split one placeholder into several differently formatted runs. Work backwards
 * in the original character offsets so a replacement never becomes another placeholder. */
function replaceGroup(nodes: Element[], record: Map<string, string>) {
  const text = plain(nodes)
  if (!text.includes('{{')) return
  let offset = 0
  const slots = nodes.map((node) => {
    const begin = offset
    offset += (node.textContent || '').length
    return { node, begin, end: offset }
  })
  const modified = new Set<Element>()
  for (const token of [...text.matchAll(placeholder)].reverse()) {
    const from = token.index!
    const end = from + token[0].length
    const replacement = record.get(token[1].trim())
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
    const segments = (node.textContent ?? '').split(/(\r\n?|\n|\t)/)
    if (segments.length < 2) continue
    node.textContent = segments.shift() ?? ''
    const after = node.nextSibling
    for (let i = 0; i < segments.length; i += 2) {
      const br = node.ownerDocument.createElementNS(ns, segments[i] === '\t' ? 'w:tab' : 'w:br')
      const run = node.ownerDocument.createElementNS(ns, 'w:t')
      run.setAttributeNS(xmlNs, 'xml:space', 'preserve')
      run.textContent = segments[i + 1]
      node.parentNode?.insertBefore(br, after)
      node.parentNode?.insertBefore(run, after)
    }
  }
}

export function prepareWordMerge(name: string, bytes: Uint8Array) {
  const { archive, stories, image } = openTemplate(name, bytes)
  const fields = new Map<string, number>()
  const fragments = stories.map((story) => inspectStory(story, fields))
  const preview = fragments.map((part) => part.text).join('\n\n')
  const keys = [...fields.keys()]
  if (!keys.length)
    throw new Error('模板里没有 {{列名}} 占位符。请在正文、表格或页眉页脚中插入字段再导入。')
  if (keys.length > 200 || fragments.reduce((n, f) => n + f.count, 0) > 2000)
    throw Error('一个模板最多匹配 200 个字段、2,000 处占位符。请精简模板。')
  function check(record: Map<string, string>) {
    let size = preview.length
    let breaks = 0
    for (const [key, count] of fields) {
      const value = record.get(key)
      if (value === undefined || unresolved(value))
        throw Error('模板字段未填或含双花括号。请核对「' + key + '」。')
      size += count * value.length
      breaks += count * (value.match(/\r\n?|\n|\t/g)?.length ?? 0)
    }
    if (breaks > 10000) throw Error('单份通知中要插入的换行或制表符过多，请精简名单内容。')
    if (size > 2_000_000) throw Error('单份通知内容过长，请缩短字段或减少重复次数。')
    return size
  }
  function filled(record: Map<string, string>): Story[] {
    check(record)
    return fragments.map(({ path, label, xml, count }) => {
      if (count) {
        xml = xml.cloneNode(true) as XMLDocument
        for (const p of words(xml, 'p')) for (const nodes of groups(p)) replaceGroup(nodes, record)
        if (unresolved(plain(words(xml, 't')))) throw Error(label + '仍含双花括号，请检查模板或名单值。')
      }
      return { path, label, xml }
    })
  }
  return {
    name,
    keys,
    preview,
    fields,
    check,
    filled,
    image,
    bytes: bytes.byteLength,
    render(record: Map<string, string>) {
      const next = { ...archive }
      for (const [i, part] of filled(record).entries())
        if (fragments[i].count) next[part.path] = serialize(part.xml)
      return zipSync(next, { level: 3 })
    },
  }
}
export type WordTemplate = ReturnType<typeof prepareWordMerge>
