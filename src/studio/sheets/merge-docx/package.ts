import { unzipSync, type Unzipped } from 'fflate'
import { checkZip, fileLimit } from '../../ingest'
import { attr, parseXml, word, words } from '../../documents/word-xml'

export type Story = { path: string; label: string; xml: XMLDocument }
const root = 'word/document.xml'
const active =
  /(?:vbaproject|macroenabled|macrosheet|activex|oleobject|embeddedpackage|\/package$|attachedtemplate|afchunk|webextension|altchunk|\/control$|digital-signature)/i
const forbidden =
  /(?:^|\/)(?:_xmlsignatures|embeddings|activeX|webextensions)\/|\.(?:exe|dll|bin|cmd|vbs|js|mht|html?|svgz?|docm|dotm|zip|rar)$/i
const unsupported = () =>
  Error('模板含宏、嵌入附件、签名或不支持的对象。请另存为仅含普通文字、表格和本机图片的 DOCX。')
const external = () => Error('模板含外部链接或引用。请取消超链接、嵌入所需图片后再套用。')
const invalid = () => Error('无法确认模板的文档包结构，请用 Word 另存为普通 DOCX。')
const fields = () => Error('模板含非页码域或邮件合并设置。请转换为普通文字，需要替换的内容请用 {{列名}}。')
const hidden = () => Error('模板含批注、修订、隐藏文字或绑定控件。请先在副本中清理，再套用。')
const storyName = (path: string) => {
  if (path === root) return '正文'
  const matches = /^word\/(header|footer)(\d*)\.xml$/.exec(path)
  if (matches) return (matches[1] === 'header' ? '页眉' : '页脚') + matches[2]
  if (path === 'word/footnotes.xml') return '脚注'
  if (path === 'word/endnotes.xml') return '尾注'
  return ''
}

function pathText(path: string) {
  try {
    return decodeURIComponent(path).normalize('NFKC')
  } catch {
    throw invalid()
  }
}
function unpack(bytes: Uint8Array) {
  if (bytes.length > fileLimit) throw Error('单个模板不能超过 50 MB。')
  checkZip(bytes)
  let expanded = 0,
    xml = 0
  const seen = new Set<string>()
  return unzipSync(bytes, {
    filter(file) {
      const path = pathText(file.name).toLowerCase()
      if (
        !path ||
        path.startsWith('/') ||
        /[\\:\p{Cc}]/u.test(path) ||
        /(?:^|\/)(?:\.{1,2}|__proto__)(?:\/|$)/.test(path) ||
        seen.has(path)
      )
        throw invalid()
      if (forbidden.test(path) || active.test(path)) throw unsupported()
      seen.add(path)
      expanded += Math.max(file.originalSize, file.compression === 0 ? file.size : 0)
      if (
        expanded > 128 * 1024 * 1024 ||
        seen.size > 5000 ||
        (!file.compression && file.originalSize !== file.size)
      )
        throw invalid()
      if (/\.(?:xml|rels|vml)$/i.test(path)) {
        xml += file.originalSize
        if (xml > 12 * 1024 * 1024 || file.originalSize > 6 * 1024 * 1024)
          throw Error('模板 XML 过大。请精简正文、样式或附加内容后再套用。')
      }
      return true
    },
  })
}

// Resolve package-local targets only. A relative reference can go up a level
// inside the package (e.g. ../customXml/...), never outside its root.
function linkPath(path: string, target: string) {
  const value = pathText(target).trim()
  if (!value || /[:\\\p{Cc}]/u.test(value) || value.startsWith('//')) throw external()
  const parts = value.startsWith('/') ? [] : path.split('/').slice(0, -2)
  for (const part of value.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) throw external()
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

function checkField(code: string) {
  // Do not allow a field to refresh data, call a macro or load a resource.
  if (
    !/^(?:PAGE|NUMPAGES|SECTIONPAGES|SECTION)(?:\s+\\\*\s*(?:MERGEFORMAT|CHARFORMAT|ROMAN|ARABIC|ALPHABETIC))*$/i.test(
      code.trim(),
    )
  )
    throw fields()
}

function inspect(xml: Document, story: string) {
  if (xml.createTreeWalker(xml, NodeFilter.SHOW_PROCESSING_INSTRUCTION).nextNode()) throw unsupported()
  const stack: string[] = []
  let count = 0
  for (const node of xml.getElementsByTagName('*')) {
    if (++count > 130000) throw Error('模板结构过于复杂，请精简后重试。')
    const { localName: key, namespaceURI: ns } = node
    if (/^(?:altChunk|OLEObject|object|control|subDoc|attachedTemplate|customUI|script)$/i.test(key))
      throw unsupported()
    if (/^(?:mailMerge|dataSource|odso)$/i.test(key)) throw fields()
    for (const item of node.attributes) {
      if (
        /^(?:href|src|link|relid)$/i.test(item.localName) &&
        /^(?:(?:\w+:)|[\\/]|\.{1,2}[\\/])/i.test(pathText(item.value).trim())
      )
        throw external()
      if (/\{\{|\}\}/.test(item.value)) throw Error('图片说明或属性内有占位符，请移至普通段落。')
    }
    if (ns !== word) continue
    if (
      key === 'writeProtection' ||
      (key === 'documentProtection' && /^(?:1|true|on)$/i.test(attr(node, 'enforcement')))
    )
      throw Error('此模板限制编辑，请使用有权编辑的普通 DOCX 副本。')
    if (stack.length && key === 't' && /[{}]/.test(node.textContent || '')) throw fields()
    if (
      key === 'comment' ||
      key === 'dataBinding' ||
      (story && /^(?:ins|del|delText|moveFrom|moveTo|commentReference)$/.test(key))
    )
      throw hidden()
    if (story && /^(?:vanish|webHidden)$/.test(key) && !/^(?:0|off|false)$/.test(attr(node, 'val')))
      throw hidden()
    if (key === 'fldSimple') checkField(attr(node, 'instr'))
    if (key === 'fldChar') {
      const type = attr(node, 'fldCharType')
      if (type === 'begin') stack.push('')
      else if (type === 'end') {
        if (!stack.length) throw fields()
        checkField(stack.pop()!)
      } else if (type !== 'separate' || !stack.length) throw fields()
    }
    if (key === 'instrText') {
      if (!stack.length) throw fields()
      stack[stack.length - 1] += node.textContent || ''
    }
    if (key === 'delInstrText') throw fields()
  }
  if (stack.length) throw fields()
}

/** Deleted sections can leave their XML parts in the ZIP. Never claim to
 * have filled a field that exists only in an unreferenced header or note. */
function verifyReferences(stories: Story[], targets: Map<string, string>) {
  const document = stories.find((item) => item.path === root)?.xml
  if (!document) throw invalid()
  const relation = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const refs = new Set(
    ['headerReference', 'footerReference'].flatMap((key) =>
      words(document, key).map((node) => targets.get(node.getAttributeNS(relation, 'id') ?? '')),
    ),
  )
  const marked = (node: Document | Element) =>
    /\{\{|\}\}/.test(
      words(node, 't')
        .map((t) => t.textContent)
        .join(''),
    )
  for (const { xml, path, label } of stories) {
    if (path === root || !marked(xml)) continue
    const note = /^word\/(footnote|endnote)s\.xml$/.exec(path)?.[1]
    if (note) {
      const used = new Set(words(document, note + 'Reference').map((node) => attr(node, 'id')))
      if (
        [...targets.values()].includes(path) &&
        words(xml, note).every((node) => used.has(attr(node, 'id')) || !marked(node))
      )
        continue
    } else if (refs.has(path)) continue
    throw Error(label + '有未被正文引用的字段，请在模板副本中清理后重试。')
  }
}

// This differs from importing a document as text: all untouched parts are
// redistributed, so check relationships and non-body parts before copying.
export function openTemplate(name: string, bytes: Uint8Array) {
  if (!/\.docx$/i.test(name)) throw Error('请选择 .docx 格式的 Word 模板。')
  const archive: Unzipped = unpack(bytes)
  if (!archive[root] || !archive['[Content_Types].xml'] || !archive['_rels/.rels']) throw invalid()
  const stories: Story[] = []
  const images = new Map<string, string>()
  const targets = new Map<string, string>()
  let main = false,
    normal = false
  for (const [path, data] of Object.entries(archive)) {
    if (!/\.(?:xml|rels|vml)$/i.test(path)) continue
    const xml = parseXml(data)
    if (path === '[Content_Types].xml') {
      for (const item of xml.documentElement.children) {
        const type = item.getAttribute('ContentType') || ''
        if (active.test(type)) throw unsupported()
        if (
          item.getAttribute('PartName') === '/' + root &&
          type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
        )
          normal = true
      }
    } else if (/\.rels$/i.test(path)) {
      for (const rel of xml.documentElement.children) {
        if (rel.localName !== 'Relationship') throw invalid()
        const mode = rel.getAttribute('TargetMode'),
          type = rel.getAttribute('Type') || ''
        if ((mode && mode !== 'Internal') || /\/hyperlink$/i.test(type)) throw external()
        if (active.test(type)) throw unsupported()
        const target = linkPath(path, rel.getAttribute('Target') || '')
        if (path === 'word/_rels/document.xml.rels') {
          const id = rel.getAttribute('Id')
          if (!id || targets.has(id)) throw invalid()
          targets.set(id, target)
        }
        if (path === '_rels/.rels' && /\/officeDocument$/.test(type) && target === root) main = true
        if (/\/image$/.test(type)) {
          const from = path.replace(/_rels\/([^/]+)\.rels$/, '$1')
          images.set(from + '#' + rel.getAttribute('Id'), target)
        }
      }
    }
    const label = storyName(path)
    inspect(xml, label)
    if (label) {
      if (
        xml.documentElement.namespaceURI !== word ||
        (path === root && !xml.getElementsByTagNameNS(word, 'body').length)
      )
        throw invalid()
      stories.push({ path, label, xml })
    } else if (/\{\{|\}\}/.test(xml.documentElement.textContent || ''))
      throw Error('模板在正文、表格、页眉页脚或脚注尾注之外还有占位符，请移入普通段落。')
  }
  if (!main || !normal) throw invalid()
  verifyReferences(stories, targets)
  const rank = (s: Story) =>
    s.label.startsWith('页眉') ? 0 : s.path === root ? 1 : s.label.startsWith('页脚') ? 2 : 3
  stories.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path))
  return {
    archive,
    stories,
    image(path: string, id: string) {
      const target = images.get(path + '#' + id)
      if (!target || !/^word\/media\/[^/]+\.(?:png|jpe?g)$/i.test(target)) return
      return archive[target]
    },
  }
}
