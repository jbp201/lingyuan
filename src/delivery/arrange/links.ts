import { htmlLanguage } from '@codemirror/lang-html'
import { relativeName } from '../../code/files'
import type { Source } from '../files'
import type { Choice, Selection } from './catalog'

type Link = { file: string; request: string }
export type Hint = Link & { offer?: { kind: 'add' | 'move'; item: Choice } }

/** Only static links declared by literal HTML elements. No DOM creation,
 * fetch, dynamic imports or executing untrusted markup in the host. */
export function localTarget(base: string, value: string) {
  const s = value.trim().split(/[?#]/, 1)[0]
  if (!s || s.startsWith('/') || /[\\:]/u.test(s) || s.length > 600) return
  try {
    const url = decodeURIComponent(s)
    if (url.startsWith('/') || /[\\:%?#\p{Cf}]/u.test(url)) return
    const parts = base.split('/').slice(0, -1)
    for (const part of url.split('/')) {
      if (part === '.') continue
      if (part === '..') {
        if (!parts.length) return
        parts.pop()
      } else parts.push(part)
    }
    const path = parts.join('/')
    // Binary images can be referenced even though only text files can be
    // assembled here. Surface the missing path without enabling file reads.
    if (/\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(path)) {
      relativeName(path + '.txt')
      return path
    }
    return relativeName(path)
  } catch {
    return
  }
}
function links(file: Source) {
  const html = file.text
  const out = new Set<string>()
  let hasBase = false
  htmlLanguage.parser.parse(html).iterate({
    enter(ref) {
      if (ref.name !== 'OpenTag' && ref.name !== 'SelfClosingTag') return
      const node = ref.node
      const tag = node.getChild('TagName')
      if (!tag) return false
      const name = html.slice(tag.from, tag.to).toLowerCase()
      if (!['script', 'link', 'img', 'base'].includes(name)) return false
      const attr = new Map<string, string>()
      for (const part of node.getChildren('Attribute')) {
        const field = part.getChild('AttributeName')
        const value = part.getChild('AttributeValue') || part.getChild('UnquotedAttributeValue')
        if (!field || !value) continue
        const key = html.slice(field.from, field.to).toLowerCase()
        const v = html.slice(value.from, value.to).replaceAll('&amp;', '&')
        if (!attr.has(key)) attr.set(key, value.name === 'AttributeValue' ? v.slice(1, -1) : v)
      }
      if (name === 'base' && attr.has('href')) {
        hasBase = true
        return false
      }
      if (name === 'link' && !attr.get('rel')?.toLowerCase().split(/\s+/).includes('stylesheet'))
        return false
      const path = localTarget(file.path, attr.get(name === 'link' ? 'href' : 'src') || '')
      if (path && out.size < 120) out.add(path)
      return false
    },
  })
  return hasBase ? [] : [...out]
}
const suffix = (s: string) => s.match(/\.[^./]+$/)?.[0].toLowerCase()
export function missing(files: Source[], items: Selection[], pool: Choice[]) {
  const expected = new Map<string, string>()
  const paths = new Set(files.map((f) => f.path))
  const selected = new Set(items.map((x) => x.key))
  for (const f of files)
    if (/\.html?$/i.test(f.path)) {
      for (const needed of links(f)) if (!expected.has(needed)) expected.set(needed, f.path)
    }
  const unresolved = [...expected.entries()].filter(([name]) => !paths.has(name))
  const hints: Hint[] = []
  for (const [request, file] of unresolved) {
    const record: Hint = { file, request }
    const matches = pool.filter((item) => !selected.has(item.key) && item.source.path === request)
    const current = files
      .map((f, i) => ({ f, item: items[i] }))
      .filter(
        ({ f }) =>
          !expected.has(f.path) &&
          !/\.html?$/i.test(f.path) &&
          !!suffix(f.path) &&
          suffix(f.path) === suffix(request),
      )
    if (matches.length === 1) record.offer = { kind: 'add', item: matches[0] }
    else if (
      !matches.length &&
      current.length === 1 &&
      unresolved.filter(([name]) => suffix(name) === suffix(request)).length === 1
    )
      record.offer = { kind: 'move', item: current[0].item }
    hints.push(record)
  }
  return hints
}
