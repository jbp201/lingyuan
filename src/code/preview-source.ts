import { htmlLanguage } from '@codemirror/lang-html'
import { cssLanguage } from '@codemirror/lang-css'
import { dependency, type Page } from './preview'
import type { ElementRef, RuleRef, RuntimeError } from './preview-protocol'

export type Location = { path: string; line: number; column: number; length: number; exact: boolean }
type Span = { path: string; from: number; length: number }
type AuthorTag = Span & { id: string; style?: Span }
type Rule = Span & { selector: string }
type Node = ReturnType<typeof htmlLanguage.parser.parse>['topNode']
const normalize = (selector: string) =>
  selector
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*([>,+~])\s*/g, '$1')
const markupLimit = 500_000
const stylesheetLimit = 800_000

function attributes(node: Node, html: string) {
  const result = new Map<string, { value: string; from: number; length: number }>()
  for (const item of node.getChildren('Attribute')) {
    const name = item.getChild('AttributeName')
    if (!name) continue
    const key = html.slice(name.from, name.to).toLowerCase()
    if (result.has(key)) continue
    const token = item.getChild('AttributeValue') ?? item.getChild('UnquotedAttributeValue')
    const value = token
      ? html
          .slice(token.from, token.to)
          .replace(/^["']|["']$/g, '')
          .replaceAll('&amp;', '&')
      : ''
    result.set(key, { value, from: item.from, length: item.to - item.from })
  }
  return result
}

function parseRules(path: string, from: number, css: string) {
  const rules: Rule[] = []
  cssLanguage.parser.parse(css).iterate({
    enter(ref) {
      if (ref.name !== 'RuleSet') return
      const block = ref.node.getChild('Block')
      if (!block) return
      const selector = css.slice(ref.from, block.from).trim()
      rules.push({ path, from: from + ref.from, length: selector.length, selector: normalize(selector) })
    },
  })
  return rules
}

/** All paths and positions are derived here, solely from the text snapshots
 * that were already loaded for this preview. Never navigate to a frame path,
 * execute a frame selector in the host, or edit markup to add trace ids. */
export function indexPage(path: string, page: Page, sources: ReadonlyMap<string, string>) {
  const tags = new Map<string, AuthorTag[]>()
  const styles: Rule[][] = []
  const scripts: (Span | undefined)[] = []
  const lines = new Map<string, number[]>()
  const html = page.html
  let insertion = html.match(/^\s*<!doctype\s+html\s*>/i)?.[0].length ?? 0
  let limited = false
  let malformed = false
  let budget = stylesheetLimit
  let omittedUntil = -1
  const sheets = new Map<string, Rule[]>()
  const source = (input: string): Span | undefined => {
    const file = dependency(path, input)
    const text = page.files.get(input)
    if (!file || text === undefined || sources.get(file) !== text) return
    return { path: file, from: 0, length: text.length }
  }
  function addSheet(span?: Span) {
    if (!span) {
      styles.push([])
      return
    }
    const existing = span.path === path ? undefined : sheets.get(span.path)
    if (existing) {
      styles.push(existing)
      return
    }
    if (span.length > budget || styles.length >= 800) {
      limited = true
      styles.push([])
      return
    }
    budget -= span.length
    const text = sources.get(span.path)!.slice(span.from, span.from + span.length)
    const rules = parseRules(span.path, span.from, text)
    styles.push(rules)
    if (span.path !== path) sheets.set(span.path, rules)
  }
  function collect() {
    if (html.length > markupLimit) {
      limited = true
      return
    }
    let firstScript = false
    htmlLanguage.parser.parse(html).iterate({
      enter(ref) {
        if (ref.from < omittedUntil || ref.name === 'StyleSheet' || ref.name === 'Script') return false
        if (ref.type.isError) malformed = true
        if (ref.name !== 'OpenTag' && ref.name !== 'SelfClosingTag') return
        const node = ref.node
        const token = node.getChild('TagName')
        if (!token) return
        const tag = html.slice(token.from, token.to).toLowerCase()
        const attrs = attributes(node, html)
        if (
          ['template', 'iframe', 'object', 'embed', 'frame'].includes(tag) ||
          (tag === 'form' && attrs.has('target'))
        ) {
          omittedUntil = node.parent?.to ?? node.to
          return false
        }
        const body = () => {
          const end = node.parent?.getChild('CloseTag')?.from ?? node.parent?.to ?? node.to
          return { path, from: node.to, length: Math.max(0, end - node.to) }
        }
        if (tag === 'head' && !firstScript && node.getChild('EndTag')) insertion = node.to
        if (tag === 'script') {
          firstScript = true
          const type = attrs.get('type')?.value || 'text/javascript'
          if (!['text/javascript', 'application/javascript', 'module'].includes(type)) return false
          const raw = attrs.get('src')?.value
          const span = raw ? source(raw) : body()
          if (span?.length) scripts.push(span)
        } else if (tag === 'style') addSheet(body())
        else if (tag === 'link' && attrs.get('rel')?.value.toLowerCase() === 'stylesheet')
          addSheet(source(attrs.get('href')?.value ?? ''))
        else {
          const entries = tags.get(tag) ?? []
          const style = attrs.get('style')
          entries.push({
            path,
            from: ref.from,
            length: ref.to - ref.from,
            id: attrs.get('id')?.value || '',
            style: style ? { path, from: style.from, length: style.length } : undefined,
          })
          tags.set(tag, entries)
        }
        return false
      },
    })
  }
  try {
    collect()
  } catch {
    // A parser failure must not take down the original isolated preview.
    tags.clear()
    styles.length = scripts.length = 0
    limited = true
  }

  function offsets(file: string) {
    let starts = lines.get(file)
    if (starts) return starts
    const text = sources.get(file)!
    starts = [0]
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
    lines.set(file, starts)
    return starts
  }
  function locate(span: Span, exact = true): Location {
    const starts = offsets(span.path)
    let low = 0,
      high = starts.length
    while (low + 1 < high) {
      const mid = (low + high) >>> 1
      if (starts[mid] <= span.from) low = mid
      else high = mid
    }
    return {
      path: span.path,
      line: low + 1,
      column: span.from - starts[low] + 1,
      length: Math.min(240, span.length),
      exact: exact && !malformed,
    }
  }
  function element(ref: ElementRef, inline = false): Location | undefined {
    const origin = ref.origin
    if (!origin || (inline && !origin.direct) || (origin.direct && origin.tag !== ref.tag)) return
    const entries = tags.get(origin.tag)
    if (!entries?.length) return
    let entry = entries[origin.order]
    const consistent = entries.length === origin.count && entry?.id === origin.id
    if (!consistent) {
      if (!origin.id) return
      const matches = entries.filter((item) => item.id === origin.id)
      if (matches.length !== 1) return
      entry = matches[0]
    }
    const target = inline ? entry.style : entry
    if (target) return locate(target, origin.direct && consistent)
  }
  function rule(ref: RuleRef): Location | undefined {
    if (ref.changed || ref.owner < 0 || ref.owners !== styles.length) return
    const rules = styles[ref.owner]
    if (!rules?.length) return
    const selector = normalize(ref.selector)
    const span = rules[ref.order]
    if (rules.length === ref.count && span?.selector === selector) return locate(span)
    const matches = rules.filter((item) => item.selector === selector)
    if (matches.length === 1) return locate(matches[0], false)
  }
  function runtime(error: RuntimeError): Location | undefined {
    const span = scripts[error.script]
    if (!span || !error.line || !error.column) return
    const starts = offsets(span.path)
    const first = locate(span).line - 1
    const line = first + error.line - 1
    const start = error.line === 1 ? span.from : starts[line]
    if (start === undefined) return
    const from = start + error.column - 1
    if (from >= span.from + span.length || from >= (starts[line + 1] ?? Infinity)) return
    // Blob order gives only an approximate position.
    return locate({ path: span.path, from, length: 1 }, false)
  }
  return { insertion, limited: limited || malformed, element, rule, runtime }
}
