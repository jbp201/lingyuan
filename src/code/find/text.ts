import { relativeName } from '../files'

export type SearchSpec = {
  query: string
  path: string
  extensions: string
  matchCase: boolean
  whole: boolean
}

export function literalPattern({ query, matchCase, whole }: SearchSpec) {
  if (!query || query.length > 512 || /[\r\n\0\p{Cs}]/u.test(query))
    throw Error('请输入单行查找文字，最多 512 个字符。首尾空格也参与匹配。')
  const text = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // JS's ASCII-only \b does not give the expected result for 中文 and $name.
  const word = '[$_\\p{ID_Continue}\\u200c\\u200d]'
  const source = whole ? '(?<!' + word + ')' + text + '(?!' + word + ')' : text
  return new RegExp(source, matchCase ? 'gu' : 'giu')
}

export function fileFilter({ path, extensions }: SearchSpec) {
  const relative = path.trim().replaceAll('\\', '/')
  if (relative.startsWith('/')) throw Error('请使用项目内的相对目录或文件名。')
  const input = relative.replace(/^\.\//, '').replace(/\/+$/, '')
  const folder = input === '.' || !input ? '' : relativeName(input).toLowerCase()
  const accept: string[] = []
  const exclude: string[] = []
  for (const part of extensions
    .trim()
    .toLowerCase()
    .split(/[\s,，;；]+/u)
    .filter(Boolean)) {
    const suffix = part.replace(/^!/, '').replace(/^\*?\./, '')
    if (!/^[\p{L}\p{N}_+-]+(?:\.[\p{L}\p{N}_+-]+)*$/u.test(suffix))
      throw Error('扩展名可填 ts, tsx, !test.ts。空格或逗号分隔，前加 ! 表示排除。')
    ;(part.startsWith('!') ? exclude : accept).push('.' + suffix)
  }
  // This is a predicate over the authorized tree only. Filters never become
  // a request to open a directory or read an arbitrary user-provided path.
  return (path: string) => {
    const name = path.toLowerCase()
    return (
      (!folder || name === folder || name.startsWith(folder + '/')) &&
      (!accept.length || accept.some((ext) => name.endsWith(ext))) &&
      !exclude.some((ext) => name.endsWith(ext))
    )
  }
}

type Anchor = { ordinal: number; at: number; line: number; start: number }
export type MatchIndex = { count: number; anchors: Anchor[] }
export type Position = {
  ordinal: number
  from: number
  to: number
  line: number
  column: number
  prefix: string
  original: string
  suffix: string
}

// Index by character span, not by hit. A minified file with hundreds of
// thousands of adjacent matches still needs only a few seek points.
export function indexText(text: string, pattern: RegExp): MatchIndex {
  const anchors: Anchor[] = []
  let count = 0
  let next = 0
  let line = 1
  let start = 0
  let newline = text.indexOf('\n')
  pattern.lastIndex = 0
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index >= next) {
      while (newline >= 0 && newline < match.index) {
        line++
        start = newline + 1
        newline = text.indexOf('\n', start)
      }
      anchors.push({ ordinal: count, at: match.index, line, start })
      next = match.index + 16384
    }
    count++
  }
  return { count, anchors }
}

export function positions(text: string, index: MatchIndex, pattern: RegExp, offset: number, limit: number) {
  if (offset < 0 || offset >= index.count) return []
  let anchor = index.anchors[0]
  for (const point of index.anchors) {
    if (point.ordinal > offset) break
    anchor = point
  }
  const rows: Position[] = []
  let { ordinal, line, start } = anchor
  let newline = text.indexOf('\n', anchor.at)
  pattern.lastIndex = anchor.at
  while (rows.length < limit && ordinal < index.count) {
    const hit = pattern.exec(text)
    if (!hit) throw Error('匹配位置已变化，请重新查找。')
    const from = hit.index
    const to = pattern.lastIndex
    if (ordinal >= offset) {
      while (newline >= 0 && newline < from) {
        line++
        start = newline + 1
        newline = text.indexOf('\n', start)
      }
      const end = newline >= 0 ? newline : text.length
      let left = Math.max(start, from - 78)
      let right = Math.min(end, to + 105)
      if (left > start && text.codePointAt(left - 1)! > 0xffff) left--
      if (right < end && text.codePointAt(right - 1)! > 0xffff) right++
      rows.push({
        ordinal,
        from,
        to,
        line,
        column: from - start + 1,
        prefix: (left === start ? '' : '…') + text.slice(left, from),
        original: hit[0],
        suffix: text.slice(to, right) + (right === end ? '' : '…'),
      })
    }
    ordinal++
  }
  return rows
}
