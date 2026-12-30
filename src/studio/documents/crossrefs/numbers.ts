import { tableCaption, walkPaperLines } from '../thesis/plan'

export type Kind = '图' | '表'
export type Span = { at: number; end: number; line: number }
export type Label = { kind: Kind; raw: string; key: string; digits: string }
export type Mention = Span & Label & { left: string; right: string }

// The text preceding the number, including Chinese typography spaces, is
// kept byte-for-byte when a different target is chosen.
const token =
  /([图表])[ \t　\u00a0\u202f]{0,8}([0-9０-９]{1,3}(?:[ \t　\u00a0\u202f]{0,4}[.．\-–—－][ \t　\u00a0\u202f]{0,4}[0-9０-９]{1,3})?)(?![0-9０-９])/gu
const first = new RegExp('^' + token.source + '(?=$|[\\s、：:])', 'u')
function parse(m: RegExpMatchArray): Label {
  const kind = m[1] as Kind,
    digits = m[2]
  const key =
    kind +
    digits
      .replace(/\s/g, '')
      .replace(/[.．–—－]/g, '-')
      .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
  return { kind, digits, key, raw: m[0] }
}
export function labelOf(title: string) {
  const match = first.exec(title)
  return match ? parse(match) : undefined
}

const pairs: Record<string, string> = {
  '“': '”',
  '‘': '’',
  "'": "'",
  '「': '」',
  '『': '』',
  '《': '》',
  '"': '"',
  '[': ']',
  '\\(': '\\)',
  '\\[': '\\]',
  '<!--': '-->',
}
function closeAt(line: string, end: string, from: number) {
  while (from < line.length) {
    const pos = line.indexOf(end, from)
    if (pos < 0) break
    if (end.startsWith('`') || end.startsWith('$')) {
      let next = pos + end.length
      while (line[next] === end[0]) next++
      if (next > pos + end.length || (end === '$' && line[pos - 1] === '\\')) {
        from = next
        continue
      }
    }
    return pos + end.length
  }
  return -1
}

/** Mask, rather than remove, non-prose ranges so UTF-16 offsets are exact. */
function proseMask() {
  let carry = ''
  return (line: string) => {
    const marks = /`+|\$\$?|\\\(|\\\[|<!--|[‘“「『《"'\[]|(?:https?:\/\/|www\.)[^\s，。；！？]*/gi
    let masked = '',
      cursor = 0
    if (!line.trim() && carry !== '-->') carry = ''
    while (cursor < line.length) {
      marks.lastIndex = cursor
      const match = carry ? null : marks.exec(line)
      if (!carry && !match) break
      const start = match?.index ?? cursor
      const open = match?.[0] ?? ''
      const after = start + open.length
      if (
        !carry &&
        ((line[start - 1] === '\\' && open !== '\\(' && open !== '\\[') ||
          (open === "'" && /[A-Za-z]/.test(line[start - 1] ?? '')))
      ) {
        masked += line.slice(cursor, after)
        cursor = after
        continue
      }
      const marker = carry || pairs[open] || open
      let end = /^(?:http|www)/i.test(open) ? after : closeAt(line, marker, after)
      if (open === '[' && line[end] === '(') {
        let depth = 1
        end++
        while (end < line.length && depth) {
          if (line[end] === '(') depth++
          if (line[end] === ')') depth--
          end++
        }
      }
      const multiline = marker.startsWith('`') || ['-->', '\\]', '\\)', '$$'].includes(marker)
      carry = end < 0 && multiline ? marker : ''
      if (end < 0) end = line.length
      masked += line.slice(cursor, start) + '\u0000'.repeat(end - start)
      cursor = end
    }
    return masked + line.slice(cursor)
  }
}

function inProse(line: string, pos: number, length: number) {
  const left = line.slice(Math.max(0, pos - 90), pos)
  const right = line.slice(pos + length, pos + length + 30)
  const clause = left.split(/[。！？；]/).pop() ?? ''
  if (
    /(?:示例|例示|举例|样例|例如|譬如|比如|模板|占位|举个例|假设|写法|格式为|编号为|例\s*[一二三四五六七八九十\d]*\s*[:：])/.test(
      clause,
    )
  )
    return false
  if (/(?:附|插|列|视|图|地|试|绘|线|条|示意|流程|统计|示范|曲线|同比)[\s*_]*$/.test(left)) return false
  if (/(?:图|表)\s*[\d０-９]+\s*[–—~～至到\-]\s*$/.test(left)) return false
  // Ranges, missing type names in lists, subfigures, compound decimals,
  // numerical quantities and examples need human interpretation.
  if (
    /^[A-Za-zＡ-Ｚａ-ｚ]/.test(right) ||
    /^[\s*_]*(?:[~～–—至到\-．.－]\s*(?:[0-9０-９]|[图表]\s*\d)|[、,，和及与]\s*[0-9０-９]|[（(]\s*[a-zA-Z0-9一二三四五六七八九十]|[%％×个项张种倍页年月日])/.test(
      right,
    )
  )
    return false
  if (
    /(?:如|参见|见|查看|参考|参照|查阅|对照|比较|根据|结合|通过|由|从|在|于|以及|及|和|与|或|按|依据|对比|详列|对应|显示在)[：:\s*_]*$/.test(
      left,
    )
  )
    return true
  if (left.trim() && !/[，。；：？！、()（）,;:\s*_]$/.test(left)) return false
  return /^[\s*_]*(?:所示|所列|示出|比较|中|可见|给出|呈现|列出|反映|显示|表明|记录|描绘|展示|说明|对比|对应|与|和|及|为|分别|、[图表]|[）)。，；])/.test(
    right,
  )
}

const headingBlock =
  /^(?:参考文献|参考资料|文献目录|图目录|表目录|图表目录|插图目录|表格目录|图表引用示例|编号示例|references|bibliography)$/i
export function mentionsOf(text: string, excluded: Set<number>, chapter: Set<Kind>) {
  const mentions: Mention[] = []
  const unattached: Span[] = []
  const mask = proseMask()
  let bibliography = 0
  let example = 0
  walkPaperLines(text, (line, index, at) => {
    if (excluded.has(index)) return
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/)
    if (heading) {
      if (heading[1].length <= bibliography) bibliography = 0
      if (headingBlock.test(heading[2].replace(/^(?:第[一二三四五六七八九十\d]+章|\d+)[、．.\s]*/, '')))
        bibliography = heading[1].length
      return
    }
    if (bibliography || /^(?: {4}|\t|\s*(?:>|!\[|图题[:：]|\[[^\]]+\]:))/.test(line)) return
    if (example && index - example <= 2 && line.trim()) {
      example = 0
      return
    }
    if (/(?:示例|样例|例如|比如|例示|举例|例\s*[一二三四五六七八九十\d]+)(?:如下)?\s*[：:]\s*$/.test(line))
      example = index
    if (tableCaption(line)) {
      unattached.push({ line: index, at, end: at + line.length })
      if (unattached.length > 1000) throw new RangeError()
      return
    }
    const prose = mask(line)
    if (!/[图表]/.test(prose) || /<\/?[a-z][^>]*>/i.test(prose)) return
    for (const match of prose.matchAll(token)) {
      const raw = parse(match)
      const offset = match.index!
      if (raw.key.includes('-') && !chapter.has(raw.kind)) continue
      if (!inProse(prose, offset, raw.raw.length)) continue
      const end = offset + raw.raw.length
      mentions.push({
        ...raw,
        line: index,
        at: at + offset,
        end: at + end,
        left: (offset > 42 ? '…' : '') + line.slice(Math.max(0, offset - 42), offset),
        right: line.slice(end, end + 52) + (line.length > end + 52 ? '…' : ''),
      })
      if (mentions.length > 5000) throw new RangeError()
    }
  })
  return { mentions, unattached }
}
