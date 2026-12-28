export const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export const math = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
export const xmlSpace = 'http://www.w3.org/XML/1998/namespace'
export const words = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS(word, name))
export const attr = (element: Element, name: string) => element.getAttributeNS(word, name) || ''
export function parseXml(bytes: Uint8Array) {
  const value = new TextDecoder().decode(bytes)
  if (/<!DOCTYPE/i.test(value)) throw new Error('不支持带有文档类型声明的 Word XML。')
  const xml = new DOMParser().parseFromString(value, 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('无法读取 Word XML 文档。')
  return xml
}
export const serialize = (doc: Document) =>
  new TextEncoder().encode(new XMLSerializer().serializeToString(doc))
export function runText(doc: Document, value: string) {
  const node = doc.createElementNS(word, 'w:r')
  const text = doc.createElementNS(word, 'w:t')
  text.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
  text.textContent = value
  node.append(text)
  return node
}
