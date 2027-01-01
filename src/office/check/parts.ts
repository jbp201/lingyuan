import { unzipSync, type Unzipped } from 'fflate'
import { checkZip } from '../../studio/ingest'

export class Invalid extends Error {}
export class TooLarge extends Error {}
export type Checkpoint = () => Promise<void>
export const all = (parent: Document | Element, tag: string) =>
  Array.from(parent.getElementsByTagNameNS('*', tag))
export const first = (parent: Document | Element | undefined, tag: string) =>
  parent?.getElementsByTagNameNS('*', tag)[0]
export const children = (parent: Element, tag: string) =>
  Array.from(parent.children).filter((c) => c.localName === tag)
export const child = (parent: Element | undefined, tag: string) =>
  parent && Array.from(parent.children).find((c) => c.localName === tag)
export function attribute(node: Element | undefined, key: string) {
  return node ? Array.from(node.attributes).find((a) => a.localName === key)?.value : undefined
}
export const textRuns = (el: Element) =>
  all(el, 't')
    .map((t) => t.textContent ?? '')
    .join('')
export const normalized = (value: string) => value.replace(/\s+/gu, ' ').trim()

/** All inputs are freshly exported in-memory packages. Resolve internal
 * relationships against package paths only. Never follow external URLs. */
function resolve(parent: string, raw: string) {
  if (!raw || /[:\\\p{Cc}]/u.test(raw) || raw.startsWith('//')) throw new Invalid()
  const path = raw.startsWith('/') ? [] : parent.split('/').slice(0, -1)
  for (const p of raw.split('/')) {
    if (!p || p === '.') continue
    if (p === '..') {
      if (!path.length) throw new Invalid()
      path.pop()
    } else path.push(p)
  }
  return path.join('/')
}

export class Package {
  private data: Unzipped
  private names = new Set<string>()
  private present = new Set<string>()
  constructor(bytes: Uint8Array, slideImages = false) {
    const limit = 1024 * 1024
    if (bytes.byteLength > 24 * limit) throw new TooLarge()
    checkZip(bytes)
    let total = 0
    this.data = unzipSync(bytes, {
      filter: (part) => {
        const { name, originalSize } = part
        if (
          !name ||
          name.startsWith('/') ||
          /[\\:\p{Cc}]/u.test(name) ||
          /(?:^|\/)\.\.(?:\/|$)/.test(name) ||
          this.names.has(name)
        )
          throw new Invalid()
        this.names.add(name)
        if (originalSize > 0) this.present.add(name)
        const image = slideImages && /^ppt\/media\/[^/]+\.(?:png|jpe?g)$/i.test(name)
        if (!image && !/\.(?:rels|xml|xlsx)$/i.test(name)) return false
        const size = Math.max(originalSize, part.compression === 0 ? part.size : 0)
        total += size
        if (size > 10 * limit || total > 32 * limit) throw new TooLarge()
        return true
      },
    })
    if (!this.data['[Content_Types].xml'] || !this.data['_rels/.rels']) throw new Invalid()
  }
  has(path: string) {
    return this.present.has(path)
  }
  raw(path: string) {
    const file = this.data[path]
    if (!file?.length) throw new Invalid()
    return file
  }
  xml(path: string) {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(this.raw(path))
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw new Invalid()
    let tags = 0
    for (let at = source.indexOf('<'); at >= 0; at = source.indexOf('<', at + 1))
      if (++tags > 350_000) throw new TooLarge()
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Invalid()
    if (doc.getElementsByTagName('*').length > 190_000) throw new TooLarge()
    return doc
  }
  links(path: string) {
    const at = path.lastIndexOf('/') + 1
    const rel = path.slice(0, at) + '_rels/' + path.slice(at) + '.rels'
    const map = new Map<string, string>()
    if (!this.has(rel)) return map
    for (const item of all(this.xml(rel), 'Relationship')) {
      if (item.getAttribute('TargetMode') === 'External') continue
      const id = item.getAttribute('Id')
      if (!id || map.has(id)) throw new Invalid()
      map.set(id, resolve(path, item.getAttribute('Target') ?? ''))
    }
    return map
  }
  main(path: string) {
    if (!Array.from(this.links('').values()).includes(path)) throw new Invalid()
    return this.xml(path)
  }
}
