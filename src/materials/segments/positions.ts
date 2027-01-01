/** Positions always describe the unmodified attachment snapshot. The reader
 * folds CRLF to LF. Its final newline does not create another line. */
export type Range = { from: number; to: number; line: number; column: number; hit?: number }
export const maxRanges = 8
export const maxSpan = 4096 // TextReader can keep a selection across two display blocks.

type Checkpoint = { from: number; line: number; pairs: number }
type Start = { offset?: number; line?: number; column?: number }

const stride = 128
const breaks = () => /\r\n?|\n/g
const number = (n: number, lo: number, hi: number) => Number.isSafeInteger(n) && n >= lo && n <= hi
export function boundary(text: string, at: number) {
  return (
    number(at, 0, text.length) &&
    !(
      at &&
      at < text.length &&
      ((text[at - 1] === '\r' && text[at] === '\n') || text.codePointAt(at - 1)! > 0xffff)
    )
  )
}

/** Avoid splitting joined emoji and accents at a *generated* crop boundary
 * on supported platforms. Never silently move a user-specified start. */
export function cropBoundary(text: string) {
  let segments: Intl.Segments | undefined
  return (target: number, forward = false) => {
    if (target <= 0) return 0
    if (target >= text.length) return text.length
    let at = target
    if (!boundary(text, at)) at += forward ? 1 : -1
    if (at === 0 || at === text.length || typeof Intl.Segmenter !== 'function') return at
    segments ??= new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    }).segment(text)
    const cluster = segments.containing(at)
    return !cluster || cluster.index === at ? at : cluster.index + (forward ? cluster.segment.length : 0)
  }
}

function prior<T extends { from: number }>(points: T[], at: number) {
  let left = 0,
    right = points.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (points[mid].from > at) right = mid
    else left = mid + 1
  }
  return left - 1
}

// These are labels in the supplied copy, not a claim about PDF pagination.
// Accept stand-alone page headers, including Studio's bookmark heading.
// A discussion such as “详见第 4 页” must never reset the page.
function pageLabel(row: string) {
  const label = row
    .normalize('NFKC')
    .replace(/^#{1,6}\s+/u, '')
    .replace(/^(?:【(.+)】|\[(.+)\])$/u, (_all, a, b) => String(a || b).trim())
  const match =
    /^(?:PDF\s*)?(?:第\s*(\d{1,7})\s*页(?:\s*(?:\/\s*共\s*\d{1,7}\s*页|·\s*书签))?|Page\s+(\d{1,7})(?:\s+of\s+\d{1,7})?)$/iu.exec(
      label,
    )
  const value = Number(match?.[1] ?? match?.[2])
  return value > 0 ? value : undefined
}

function title(row: string) {
  if (/^#{1,6}[ \t]+\S/u.test(row) || /^\\(?:chapter|(?:sub){0,2}section|part)\*?\{[^{}]+\}$/u.test(row))
    return true
  if (row.length > 78 || /[\t|。！？；!?,，;]/u.test(row)) return false
  return (
    /^(?:第[零〇一二两三四五六七八九十百千万\d]{1,9}(?:章|节|篇|卷|部分)|(?:章节|chapter|section|appendix)\s+\w+)(?:[\s.．、:：—-].+)?$/iu.test(
      row,
    ) ||
    /^(?:摘要|引言|绪论|研究方法|实验方法|实验结果|结果与讨论|结论|致谢|参考文献|附录(?:\s*[A-Z\d])?|abstract|introduction|methods?|results?|discussion|conclusions?|references)$/iu.test(
      row,
    )
  )
}

/** One sparse line index for both the tool result and the local reader.
 * No retained copy or cache of file names, queries, or attachment text. */
export function positions(text: string, outline?: Start) {
  const checkpoints: Checkpoint[] = []
  const pages: { from: number; page: number }[] = []
  const headings: { from: number; to: number }[] = []
  let line = 1,
    from = 0,
    pairs = 0,
    fence = ''
  const scan = breaks()
  while (true) {
    if ((line - 1) % stride === 0) checkpoints.push({ from, line, pairs })
    const match = scan.exec(text)
    const end = match?.index ?? text.length
    if (end > from) {
      const head = text.slice(from, Math.min(end, from + 164))
      const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(head)
      if (fence) {
        if (
          marker &&
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          !text.slice(from + marker[0].length, end).trim()
        )
          fence = ''
      } else if (marker) fence = marker[1]
      else if (end - from <= 160) {
        const row = head.trim()
        const page = row.length <= 55 && /第|[pＰｐ]/iu.test(row) ? pageLabel(row) : undefined
        if (page) pages.push({ from, page })
        if (
          outline &&
          headings.length <= maxRanges &&
          row &&
          end > (outline.offset ?? 0) &&
          line >= (outline.line ?? 1) &&
          (page || title(row))
        ) {
          const left =
            line === outline.line ? from + (outline.column ?? 1) - 1 : Math.max(from, outline.offset ?? 0)
          if (left < end) headings.push({ from: left, to: end })
        }
      }
    }
    if (!match || scan.lastIndex === text.length) break
    if (match[0].length === 2) pairs++
    from = scan.lastIndex
    line++
  }
  const count = line
  function point(offset: number) {
    let { from, line, pairs } = checkpoints[prior(checkpoints, offset)]
    const pattern = breaks()
    pattern.lastIndex = from
    for (;;) {
      const match = pattern.exec(text)
      if (!match || pattern.lastIndex > offset) break
      if (match[0].length === 2) pairs++
      if (pattern.lastIndex === text.length) {
        return { line, column: match.index - from + 2, reader: offset - pairs }
      }
      from = pattern.lastIndex
      line++
    }
    return { line, column: offset - from + 1, reader: offset - pairs }
  }

  function startAt(q: Start) {
    if (q.offset !== undefined) {
      if (q.line !== undefined || q.column !== undefined) throw Error('offset 与行列只能指定一种。')
      if (!boundary(text, q.offset)) throw Error('offset 超出当前副本或位于字符、换行符中间。')
      return q.offset
    }
    if (q.line === undefined && q.column !== undefined) throw Error('指定列时也需要行号。')
    const row = q.line ?? 1,
      column = q.column ?? 1
    if (!number(row, 1, count)) throw Error('行号超出当前副本。')
    const group = checkpoints[Math.floor((row - 1) / stride)]
    const pattern = breaks()
    pattern.lastIndex = group.from
    for (let n = group.line; n < row; n++) pattern.exec(text)
    const from = pattern.lastIndex
    const end = pattern.exec(text)?.index ?? text.length
    const at = from + column - 1
    if (!number(column, 1, end - from + 1) || !boundary(text, at))
      throw Error('列号超出当前行或位于字符中间。')
    return at
  }
  function pageAt(offset: number) {
    const index = prior(pages, offset)
    return {
      page: pages[index]?.page,
      from: pages[index]?.from ?? 0,
      to: pages[index + 1]?.from ?? text.length,
    }
  }
  function range(from: number, to: number): Range {
    const { line, column } = point(from)
    return { from, to, line, column }
  }
  return { point, range, startAt, pageAt, headings, lines: count }
}
