import { unzipSync, zipSync, type Unzipped } from 'fflate'
import { attr, parseXml, serialize, word, words, xmlSpace } from '../../../studio/documents/word-xml'
import { author, folded, invalid, type Counts, type Kind, type Pair } from './plan'

const content = '[Content_Types].xml'
const root = '_rels/.rels'
const local = 'word/_rels/document.xml.rels'
const body = 'word/document.xml'
const settings = 'word/settings.xml'
const styles = 'word/styles.xml'
const parts = new Set([content, root, local, body, settings, styles])
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const format = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'

// Only a fresh docx-library package is accepted here. No original ZIP,
// external target, secondary text part, comment or property is imported.
function metadata(parts: Unzipped, prune: boolean) {
  function keep(name: string, expected: Record<string, string>, types = false) {
    if (!parts[name]) throw invalid()
    const xml = parseXml(parts[name])
    const namespace =
      'http://schemas.openxmlformats.org/package/2006/' + (types ? 'content-types' : 'relationships')
    if (
      xml.documentElement.namespaceURI !== namespace ||
      xml.documentElement.localName !== (types ? 'Types' : 'Relationships')
    )
      throw invalid()
    const waiting = new Map(Object.entries(expected))
    const ids = new Set<string>()
    for (const el of Array.from(xml.documentElement.children)) {
      if (el.namespaceURI !== namespace) throw invalid()
      const ext = types && el.localName === 'Default'
      const key = el.getAttribute(types ? (ext ? 'Extension' : 'PartName') : 'Target')
      const value = el.getAttribute(types ? 'ContentType' : 'Type')
      if (!key || !waiting.has(key)) {
        if (!prune) throw invalid()
        el.remove()
        continue
      }
      if (value !== waiting.get(key) || el.hasAttribute('TargetMode') || el.children.length) throw invalid()
      if (types) {
        if (el.localName !== (ext ? 'Default' : 'Override')) throw invalid()
      } else {
        const id = el.getAttribute('Id')
        if (el.localName !== 'Relationship' || !id || ids.has(id)) throw invalid()
        ids.add(id)
      }
      waiting.delete(key)
    }
    if (waiting.size) throw invalid()
    if (prune) parts[name] = serialize(xml)
  }
  keep(
    content,
    {
      xml: 'application/xml',
      rels: 'application/vnd.openxmlformats-package.relationships+xml',
      ['/' + body]: format + 'document.main+xml',
      ['/' + settings]: format + 'settings+xml',
      ['/' + styles]: format + 'styles+xml',
    },
    true,
  )
  keep(root, { [body]: rel + 'officeDocument' })
  keep(local, { 'styles.xml': rel + 'styles', 'settings.xml': rel + 'settings' })
}

export function bodyOnly(generated: Uint8Array) {
  const selected = unzipSync(generated, { filter: (item) => parts.has(item.name) })
  if (Object.keys(selected).length !== parts.size) throw invalid()
  metadata(selected, true)
  return zipSync(selected, { level: 4 })
}

function kind(element: Element) {
  if (element.namespaceURI !== word) throw invalid()
  return element.localName
}
function textOf(run: Element, deleted: boolean) {
  if (kind(run) !== 'r' || run.children.length !== 1) throw invalid()
  const child = run.children[0]
  if (kind(child) === 'tab' && !child.childNodes.length) return '\t'
  if (
    kind(child) !== (deleted ? 'delText' : 't') ||
    child.children.length ||
    child.getAttributeNS(xmlSpace, 'space') !== 'preserve'
  )
    throw invalid()
  const value = child.textContent
  if (!value || /[\r\n\t]/u.test(value)) throw invalid()
  return value
}

/** Interpret the final serialized WordprocessingML, including paragraph
 * marks. Do not infer a newline merely because two w:p nodes are adjacent. */
function readings(doc: Document) {
  const blocks = words(doc, 'body')
  if (
    blocks.length !== 1 ||
    kind(doc.documentElement) !== 'document' ||
    doc.documentElement.children.length !== 1 ||
    doc.documentElement.firstElementChild !== blocks[0]
  )
    throw invalid()
  const nodes = Array.from(blocks[0].children)
  const section = nodes.pop()
  if (!section || kind(section) !== 'sectPr' || !nodes.length) throw invalid()
  const ids = new Set<number>()
  const counts: Counts = { inserted: 0, deleted: 0, addedBreaks: 0, removedBreaks: 0 }
  const old: string[] = [],
    current: string[] = []
  let textParts = 0
  function revision(node: Element, paragraph = false) {
    const type = kind(node)
    const key = attr(node, 'id')
    if (
      (type !== 'ins' && type !== 'del') ||
      !/^[1-9]\d{0,5}$/u.test(key) ||
      ids.has(Number(key)) ||
      attr(node, 'author') !== author ||
      !Number.isFinite(Date.parse(attr(node, 'date')))
    )
      throw invalid()
    ids.add(Number(key))
    if (type === 'ins') paragraph ? counts.addedBreaks++ : counts.inserted++
    else paragraph ? counts.removedBreaks++ : counts.deleted++
    return type
  }
  function add(value: string, type: Kind) {
    if (value !== '\n') textParts++
    if (type !== 'ins') old.push(value)
    if (type !== 'del') current.push(value)
  }
  for (const [i, p] of nodes.entries()) {
    if (kind(p) !== 'p') throw invalid()
    let mark: Kind = 'same'
    for (const node of Array.from(p.children)) {
      const tag = kind(node)
      if (tag === 'pPr') {
        const props = node.firstElementChild
        const stamp = props?.firstElementChild
        if (
          node !== p.firstElementChild ||
          node.children.length !== 1 ||
          !props ||
          kind(props) !== 'rPr' ||
          props.children.length !== 1 ||
          !stamp ||
          stamp.childNodes.length
        )
          throw invalid()
        mark = revision(stamp, true)
      } else if (tag === 'r') add(textOf(node, false), 'same')
      else {
        const type = revision(node)
        if (node.children.length !== 1) throw invalid()
        add(textOf(node.children[0], type === 'del'), type)
      }
    }
    if (i + 1 < nodes.length) add('\n', mark)
    else if (mark !== 'same') throw invalid()
  }
  if (!ids.size || ids.size !== words(doc, 'ins').length + words(doc, 'del').length) throw invalid()
  if (textParts !== words(doc, 't').length + words(doc, 'delText').length + words(doc, 'tab').length)
    throw invalid()
  return { old: old.join(''), current: current.join(''), counts }
}

export function verify(bytes: Uint8Array, pair: Pair, expected: Counts) {
  try {
    const files = unzipSync(bytes)
    const paths = Object.keys(files)
    if (paths.length !== parts.size || paths.some((name) => !parts.has(name))) throw invalid()
    metadata(files, false)
    if (kind(parseXml(files[styles]).documentElement) !== 'styles') throw invalid()
    const options = parseXml(files[settings])
    if (kind(options.documentElement) !== 'settings') throw invalid()
    const track = words(options, 'trackRevisions')
    if (track.length !== 1 || !['', '1', 'true', 'on'].includes(attr(track[0], 'val'))) throw invalid()
    const value = readings(parseXml(files[body]))
    if (
      value.current !== folded(pair.current) ||
      value.old !== folded(pair.old) ||
      (Object.keys(expected) as (keyof Counts)[]).some((key) => value.counts[key] !== expected[key])
    )
      throw invalid()
    return value.counts
  } catch {
    // Never surface parser diagnostics containing the user's text.
    throw invalid()
  }
}
