export type Area = '正文' | '标题' | '目录' | '表格' | '图注' | '脚注' | '尾注' | '参考文献' | '页脚'
export type Paragraph = { id: string; area: Area; number: number; text: string }
export type Options = { input: string; flexible: boolean; contacts: boolean; pictures: boolean }
type Span = { start: number; end: number }
export type Hit = Span & { paragraph: Paragraph }
export type Finding = {
  key: string
  value: string
  reason: '输入词' | '疑似邮箱' | '疑似手机号' | '疑似 ORCID'
  count: number
  examples: Hit[]
}
export type Check = {
  findings: Finding[]
  missing: string[]
  truncated: boolean
  manual: Paragraph[]
}
export const maxExamples = 10
const maxKeywords = 60
const maxContacts = 80
const contactPatterns: [Finding['reason'], RegExp][] = [
  ['疑似邮箱', /\b[A-Za-z0-9._%+-]{1,96}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,}\b/g],
  ['疑似手机号', /(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g],
  ['疑似 ORCID', /(?<!\d)\d{4}-\d{4}-\d{4}-\d{3}[0-9X](?!\d)/gi],
]
const flag =
  /致谢|鸣谢|作者简介|个人简历|学号|导师|课题组|实验室|奖学金|项目编号|基金|资助|单位|攻读|发表成果|通信作者|通讯作者|大学|学院|ORCID|acknowledg(?:e)?ments?|funding|grant\b|corresponding author|affiliation|https?:\/\/|\[@/i

/** Every folded code unit points back to the original text. A match across runs or full-width
 * characters can therefore be changed without rebuilding unaffected formatting. */
function project(value: string, flexible: boolean) {
  if (!flexible) return { text: value, original: (start: number, end: number) => ({ start, end }) }
  let text = ''
  const from: number[] = [],
    to: number[] = []
  let offset = 0
  for (const part of value) {
    const transformed = part
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{Cf}]/gu, '')
    for (let i = 0; i < transformed.length; i++) {
      from.push(offset)
      to.push(offset + part.length)
    }
    text += transformed
    offset += part.length
  }
  return {
    text,
    original: (start: number, end: number) => ({ start: from[start], end: to[end - 1] }),
  }
}

export function contains(value: string, selected: Set<string>, flexible: boolean) {
  if (!selected.size) return false
  const { text } = project(value, flexible)
  for (const key of selected) if (text.includes(key)) return true
  return false
}

function matches(
  value: string,
  keys: Iterable<string>,
  flexible: boolean,
  hit: (key: string, span: Span) => void,
) {
  const { text, original } = project(value, flexible)
  for (const key of keys) {
    if (!key) continue
    for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1))
      hit(key, original(i, i + key.length))
  }
}

export function check(paragraphs: Paragraph[], options: Options): Check {
  const map = new Map<string, Finding>()
  let contacts = 0,
    truncated = false
  function add(value: string, reason: Finding['reason']) {
    const key = project(value, options.flexible).text
    if (!key || map.has(key)) return
    if (reason === '输入词') {
      if (map.size >= maxKeywords || value.length > 160)
        throw new Error('最多输入 60 个检查词，每行不超过 160 个字符。')
    } else if (++contacts > maxContacts) {
      truncated = true
      return
    }
    map.set(key, { key, value, reason, count: 0, examples: [] })
  }
  for (const text of options.input.split(/\r?\n/)) if (text.trim()) add(text.trim(), '输入词')
  if (options.contacts) {
    for (const p of paragraphs) {
      for (const [reason, regex] of contactPatterns)
        for (const m of p.text.matchAll(regex)) add(m[0], reason)
      if (truncated) break
    }
  }
  const manual: Paragraph[] = []
  for (const p of paragraphs) {
    if (flag.test(p.text) || p.area === '参考文献' || p.area === '图注') manual.push(p)
    matches(p.text, map.keys(), options.flexible, (key, span) => {
      const item = map.get(key)!
      item.count++
      if (item.examples.length < maxExamples) item.examples.push({ paragraph: p, ...span })
    })
  }
  return {
    findings: [...map.values()].filter((item) => item.count),
    missing: [...map.values()].filter((item) => !item.count).map((item) => item.value),
    truncated,
    manual,
  }
}

export function examplesFor(rows: Paragraph[], item: Finding, flexible: boolean, start: number) {
  if (!start) return item.examples
  let seen = 0
  const result: Hit[] = []
  for (const p of rows) {
    matches(p.text, [item.key], flexible, (_, span) => {
      if (seen++ >= start && result.length < maxExamples) result.push({ paragraph: p, ...span })
    })
    if (result.length === maxExamples) break
  }
  return result
}

/** Only offer a jump when the original Markdown unambiguously identifies the visible passage. */
export function locationOf(text: string, hit: Hit) {
  const { paragraph, start, end } = hit
  if (paragraph.area === '目录' || paragraph.area === '参考文献') return
  for (const padding of [24, 10, 4]) {
    const left = Math.max(0, start - padding)
    const anchor = paragraph.text.slice(left, end + padding)
    if (!anchor) continue
    const at = text.indexOf(anchor)
    if (at >= 0 && text.lastIndexOf(anchor) === at)
      return { offset: at + start - left, length: end - start }
  }
}

/** Overlapping terms are handled as a union, never as a sequence of cascading replacements. */
export function spans(value: string, keys: Set<string>, flexible: boolean) {
  if (!keys.size) return []
  const ends = new Uint32Array(value.length)
  matches(value, keys, flexible, (_, span) => {
    ends[span.start] = Math.max(ends[span.start], span.end)
  })
  const merged: Span[] = []
  for (let start = 0; start < ends.length; start++) {
    const end = ends[start]
    if (!end) continue
    const prev = merged.at(-1)
    if (prev && start < prev.end) prev.end = Math.max(prev.end, end)
    else merged.push({ start, end })
  }
  return merged
}

export function replacementProblem(text: string, selected: Set<string>, flexible: boolean) {
  if (!selected.size) return ''
  if (!text.trim() || text.length > 40 || /[\p{Cc}\p{Cf}]/u.test(text))
    return '请填写 1 到 40 个可见字符作为替换文字。'
  if (contains(text, selected, flexible)) return '替换文字里仍有勾选的检查词，请更换。'
  return ''
}
