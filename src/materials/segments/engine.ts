import { cropBoundary, maxRanges, maxSpan, positions, type Range } from './positions'
export type { Range } from './positions'

export type Query = {
  op: 'locate' | 'read' | 'outline'
  term?: string
  line?: number
  column?: number
  offset?: number
}
export type Result = { text: string; ranges: Range[]; partial: boolean }
type Item = Range & { text: string; page?: number; hit?: number; hitLine?: number; hitColumn?: number }

/** No user-supplied regular expression. Match case-insensitively without
 * lowercasing the snapshot (which can change Unicode string length). */
function literal(term: string) {
  const source = term.split(/\r\n?|\n/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(source.join('(?:\\r\\n|\\r(?!\\n)|(?<!\\r)\\n)'), 'giu')
}

function failure(error: string, budget: number, partial = false): Result {
  const options = [{ error, items: [], partial }, { error, partial }, { partial: true }, {}]
  for (const option of options) {
    const text = JSON.stringify(option)
    if (text.length <= budget) return { text, ranges: [], partial: 'error' in option ? partial : true }
  }
  throw new RangeError('JSON 结果至少需要两个字符。')
}

function largest(lo: number, hi: number, fits: (n: number) => boolean) {
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(mid)) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Input must be the authorized, immutable text snapshot. No paths, file
 * handles, commands, or lookups. limit counts UTF-16 code units INCLUDING
 * JSON escaping. Every returned range refers to exactly one disclosed item. */
export function locate(text: string, query: Query, limit: number): Result {
  if (!Number.isFinite(limit) || limit < 2) throw new RangeError('请提供有效的 JSON 输出上限。')
  const budget = Math.floor(limit)
  if (typeof text !== 'string' || !text.trim()) return failure('当前副本没有可读文字。', budget)
  const op = query?.op
  if (op !== 'read' && op !== 'locate' && op !== 'outline')
    return failure('请选择 locate、read 或 outline。', budget)
  const term = typeof query.term === 'string' ? query.term : ''
  if (op === 'locate' && (term.length > 300 || !term.trim()))
    return failure('请用 1 到 300 个字符输入要查的原词。', budget)

  const index = positions(text, op === 'outline' ? query : undefined)
  const crop = cropBoundary(text)
  const meta = { op, length: text.length, lines: index.lines }
  let start: number
  try {
    start = index.startAt(query)
  } catch (error) {
    return failure(error instanceof Error ? error.message : '请核对位置。', budget)
  }

  const items: Item[] = []
  const encode = (items: Item[], next?: number, blocks?: Range[]) =>
    JSON.stringify({
      ...meta,
      items,
      blocks,
      partial: next !== undefined,
      next,
    })
  const fits = (item: Item, next?: number) => encode([...items, item], next).length <= budget
  const small = () => failure('本次额度放不下完整片段，请缩短检索词或增加额度。', budget, true)
  function finish(next?: number, blocks?: Range[]): Result {
    if (!items.length && next !== undefined) return small()
    const encoded = encode(items, next, blocks)
    if (encoded.length > budget) return small()
    return {
      text: encoded,
      ranges: items.map(({ from, to, line, column }) => ({
        from,
        to,
        line,
        column,
      })),
      partial: next !== undefined,
    }
  }
  function item(from: number, to: number, hit?: number): Item {
    const label = index.pageAt(from)
    const match = hit === undefined ? undefined : index.point(hit)
    return {
      ...index.range(from, to),
      page: to <= label.to ? label.page : undefined,
      hit,
      hitLine: match?.line,
      hitColumn: match?.column,
      text: text.slice(from, to),
    }
  }
  if (start === text.length) return finish()
  if (op === 'outline') {
    const headings = index.headings
    if (headings.length) {
      for (const [i, heading] of headings.entries()) {
        const row = item(heading.from, heading.to)
        if (items.length === maxRanges || !fits(row, headings[i + 1]?.from)) {
          if (items.length) return finish(row.from)
          // A tight budget may split a long heading. Resume INSIDE the
          // same heading, without falling through into its paragraph.
          const to = crop(largest(row.from, row.to - 1, (end) => fits(item(row.from, end), end)))
          if (to <= row.from) return small()
          items.push(item(row.from, to))
          return finish(to)
        }
        items.push(row)
      }
      return finish()
    }
    // Without headings, provide navigation bounds only. These intervals
    // contain no text, so they must not become quote or disclosure ranges.
    const span = text.length - start
    for (let count = Math.min(maxRanges, Math.ceil(span / 4000)); count > 0; count--) {
      let from = start
      const blocks: Range[] = []
      for (let i = 1; i <= count; i++) {
        const to = crop(start + Math.ceil((span * i) / count))
        if (to > from) {
          blocks.push(index.range(from, to))
          from = to
        }
      }
      if (encode(items, undefined, blocks).length <= budget) return finish(undefined, blocks)
    }
    return finish()
  }

  if (op === 'read') {
    let from = start
    while (from < text.length && items.length < maxRanges) {
      const pageEnd = index.pageAt(from).to
      const upper = crop(Math.min(pageEnd, from + maxSpan, from + budget))
      if (upper <= from) break
      let to = upper
      if (!fits(item(from, to), to === text.length ? undefined : to)) {
        const bound = largest(from, to, (end) => fits(item(from, end), end))
        to = crop(bound)
        if (to <= from) break
      }
      if (to < pageEnd) {
        // Prefer a nearby line or sentence boundary without skipping a
        // separator. The next offset includes every remaining character.
        const floor = to - Math.min(160, Math.floor((to - from) / 8))
        for (let i = to; i > floor; i--) {
          if (/[\r\n。！？]/u.test(text[i - 1]) && crop(i) === i) {
            to = i
            break
          }
        }
      }
      items.push(item(from, to))
      from = to
      if (to < pageEnd) break
    }
    return finish(from < text.length ? from : undefined)
  }

  const pattern = literal(term)
  pattern.lastIndex = start
  let match = pattern.exec(text)
  let floor = start
  while (match) {
    const hit = match.index
    const end = pattern.lastIndex
    const after = index.pageAt(end - 1).to
    const before = Math.max(index.pageAt(hit).from, floor)
    function excerpt(radius: number) {
      const from = Math.max(before, crop(hit - radius))
      const to = Math.min(after, crop(end + Math.floor(radius * 1.5), true))
      return item(from, to, hit)
    }
    const full = excerpt(88)
    if (items.length === maxRanges) return finish(full.from)
    let next = pattern.exec(text)
    // Reserve enough space for a continuation even when several nearby
    // matches share a single excerpt. A hit is never cut in two.
    const reserve = next ? text.length : undefined
    let selected = full
    if (!fits(full, reserve)) {
      const size = largest(0, 87, (n) => fits(excerpt(n), reserve))
      selected = excerpt(size)
      if (!fits(selected, reserve)) return finish(full.from)
    }
    while (next && pattern.lastIndex <= selected.to) next = pattern.exec(text)
    if (next && next.index < selected.to) selected = item(selected.from, next.index, hit)
    items.push(selected)
    floor = selected.to
    match = next
  }
  return finish()
}
