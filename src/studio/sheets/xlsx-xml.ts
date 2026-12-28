import { unzipSync, zipSync } from 'fflate'

const sheetNamespaces = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
  'http://schemas.openxmlformats.org/package/2006/relationships',
])
const xmlns = 'http://www.w3.org/2000/xmlns/'
const encode = (element: Element) =>
  new TextEncoder().encode(new XMLSerializer().serializeToString(element))

// ExcelJS dispatches by literal tag name. Some producers use e.g. x:workbook
// everywhere, even though it has the same expanded name as workbook.
function defaultNamespace(bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  const source = new TextDecoder().decode(bytes)
  if (!/<[\w.-]+:(?:workbook|worksheet|styleSheet|table|sst|Relationships)\b/.test(source)) return
  if (/<!DOCTYPE/i.test(source)) throw new Error('不支持带有文档类型声明的工作表 XML。')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  const root = doc.documentElement
  if (!root.prefix || !root.namespaceURI || !sheetNamespaces.has(root.namespaceURI)) return

  // Let the XML serializer resolve inherited prefixes. Literal cell content,
  // formulas, CDATA and attributes in other namespaces must remain intact.
  const copy = doc.createElementNS(root.namespaceURI, root.localName)
  for (const attr of Array.from(root.attributes)) {
    if (attr.namespaceURI === xmlns && (attr.localName === root.prefix || attr.name === 'xmlns')) continue
    copy.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
  }
  while (root.firstChild) copy.appendChild(root.firstChild)
  return encode(copy)
}

function spreadsheetPart(name: string) {
  return (
    name === '[Content_Types].xml' ||
    name === '_rels/.rels' ||
    /^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+|tables\/table\d+)\.xml$/.test(name) ||
    /^xl\/(?:_rels\/workbook|worksheets\/_rels\/sheet\d+)\.xml\.rels$/.test(name)
  )
}

const tabularParts = (bytes: Uint8Array) =>
  unzipSync(bytes, { filter: ({ name }) => spreadsheetPart(name) })

// ExcelJS 4.4 removes one escape from every custom format while parsing.
// Without this, 0.00\% and 0.00% become indistinguishable. Touch only the
// format definitions in the reader's in-memory copy, never the supplied file.
export function preservePercentEscapes(bytes: Uint8Array): Uint8Array {
  const name = 'xl/styles.xml'
  const styles = unzipSync(bytes, { filter: (part) => part.name === name })[name]
  if (!styles) return bytes
  const source = new TextDecoder().decode(styles)
  if (!source.includes('\\') || !source.includes('%')) return bytes
  if (/<!DOCTYPE/i.test(source)) throw new Error('不支持带有文档类型声明的工作簿样式。')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  let changed = false
  for (const item of doc.getElementsByTagNameNS('*', 'numFmt')) {
    const code = item.getAttribute('formatCode')
    if (!code?.includes('%') || !code.includes('\\')) continue
    item.setAttribute('formatCode', code.replaceAll('\\', '\\\\'))
    changed = true
  }
  if (!changed) return bytes
  const parts = tabularParts(bytes)
  parts[name] = encode(doc.documentElement)
  return zipSync(parts, { level: 0 })
}

/** Retry only the tabular data from a size-checked XLSX. Never write back to the file. */
export function spreadsheetNamespaceCopy(bytes: Uint8Array): Uint8Array | undefined {
  const parts = tabularParts(bytes)
  let changed = false
  for (const name of Object.keys(parts)) {
    const normalized = defaultNamespace(parts[name])
    if (normalized) {
      parts[name] = normalized
      changed = true
    }
  }
  if (changed) return zipSync(parts, { level: 0 })
}

// Open XML SDK Spreadsheet.Font order. ExcelJS emits size after color and
// family. Sort only properties inside each font to preserve every style index.
const fontOrder =
  'b i strike condense extend outline shadow u vertAlign sz color name family charset scheme'.split(' ')

export function assembleWorkbook(stored: Uint8Array): Uint8Array {
  const parts = unzipSync(stored)
  const styles = new DOMParser().parseFromString(
    new TextDecoder().decode(parts['xl/styles.xml']),
    'application/xml',
  )
  if (styles.documentElement.localName !== 'styleSheet') throw new Error('无法生成工作簿样式。')
  const rank = (field: Element) => {
    const index = fontOrder.indexOf(field.localName)
    return index < 0 ? fontOrder.length : index
  }
  for (const font of styles.querySelectorAll('fonts > font')) {
    const fields = Array.from(font.children).sort((a, b) => rank(a) - rank(b))
    font.append(...fields)
  }
  parts['xl/styles.xml'] = encode(styles.documentElement)
  return zipSync(parts, { level: 4 })
}
