import { completeRead, type Observation } from '../text-page'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'

type Span = { from: number; to: number }

// Projection for this post-write notice only. Never put projected ranges
// back in read_file's observation map or use them as write permission.
export class Visibility {
  private spans?: Span[]
  constructor(previous: Observation | undefined) {
    if (previous && !completeRead(previous)) this.spans = previous.spans.map((s) => ({ ...s }))
  }
  replace = (start: number, removed: number, inserted: number) => {
    if (!this.spans) return
    const end = start + removed,
      difference = inserted - removed
    const next: Span[] = []
    for (const span of this.spans) {
      if (span.from < start) next.push({ from: span.from, to: Math.min(start, span.to) })
      if (span.to > end)
        next.push({ from: Math.max(end, span.from) + difference, to: span.to + difference })
    }
    if (inserted) next.push({ from: start, to: start + inserted })
    this.spans = []
    for (const item of next.sort((a, b) => a.from - b.from)) {
      const tail = this.spans.at(-1)
      if (tail && tail.to >= item.from) tail.to = Math.max(tail.to, item.to)
      else this.spans.push(item)
    }
  }
  covers(from: number, to: number) {
    return !this.spans || this.spans.some((s) => s.from <= from && s.to >= to && s.to > s.from)
  }
}

export function showable(line: string) {
  if (
    line.length > 1024 ||
    /[\p{Cf}\p{Cs}]|(?:password|passwd|auth(?:orization)?|api[_-]?key|credential|token|secret|private[_-]?key|cookie|密码|密钥|验证码)\s*["']?\s*[:=]|[^\s@]+@[^\s@]+\.[^\s@]+/iu.test(
      line,
    )
  )
    return false
  return !suspectedSecret(line) && redact(line) === line
}
export type Position = { line: number; column: number }

export function permitted(text: string, point: Position, known?: Visibility) {
  if (
    !Number.isSafeInteger(point.line) ||
    !Number.isSafeInteger(point.column) ||
    point.line < 1 ||
    point.column < 1
  )
    return false
  let start = 0
  for (let i = 1; i < point.line; i++) {
    const next = text.indexOf('\n', start)
    if (next < 0) return false
    start = next + 1
  }
  const next = text.indexOf('\n', start)
  const end = next === -1 ? text.length : next
  if (point.column > end - start + 1 || end - start > 1024) return false
  // An empty line still requires evidence that its own break was visible.
  if (known && !known.covers(start, end === start ? end + 1 : end)) return false
  return showable(text.slice(start, end))
}
