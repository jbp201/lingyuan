import { mask, type Paper } from './model'

export type Ink = 'text' | 'quiet' | 'strong' | 'headText' | 'codeText' | 'codeDim' | 'label'
export type Fill = 'tint' | 'rule' | 'strong' | 'head' | 'sheet' | 'code' | 'codeBar' | 'question'
export type Face = { size: number; bold?: boolean; mono?: boolean }
export type Operation =
  | { kind: 'box'; x: number; y: number; w: number; h: number; radius: number; color: Fill }
  | {
      kind: 'line'
      x: number
      center: number
      w: number
      face: Face
      text: string
      color: Ink
      right?: boolean
    }
export type Page = { height: number; draw: Operation[] }

const sans = '"Manrope","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif'
const serif = '"Songti SC","STSong","SimSun","Noto Serif CJK SC",Georgia,serif'
const mono = '"JetBrains Mono",Consolas,"Microsoft YaHei","Noto Sans CJK SC",monospace'
export function family(paper: Paper, face: Face) {
  const type = face.mono ? mono : paper === 'linen' ? serif : sans
  return (face.bold ? '700 ' : '400 ') + face.size + 'px ' + type
}
export const maskWidth = (face: Face) => Math.ceil(face.size * 2.15)
export function measure(ctx: CanvasRenderingContext2D, text: string, face: Face) {
  if (!text.includes(mask)) return ctx.measureText(text).width
  const spans = text.split(mask)
  return spans.reduce(
    (sum, span) => sum + ctx.measureText(span).width,
    (spans.length - 1) * maskWidth(face),
  )
}
const graphemes =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
    : undefined
function units(text: string) {
  const result: string[] = []
  for (const [i, segment] of text.split(mask).entries()) {
    if (i) result.push(mask)
    if (graphemes) {
      for (const g of graphemes.segment(segment)) result.push(g.segment)
    } else
      for (const c of segment) {
        if (result.length && (/[\p{M}\uFE0E\uFE0F\u200d]/u.test(c) || result.at(-1)!.endsWith('\u200d')))
          result[result.length - 1] += c
        else result.push(c)
      }
  }
  return result
}

const word = /^[A-Za-z0-9_]+$/
const opening = /^[（【《〈〔「『“‘(]$/
const closing = /^[，。、！？：；）】》〉〕」』”’!?.,:;)]$/

/** All positions are in output pixels. Fit runs against the exact same
 * font used in the PNG. Never cut a grapheme or a concealment rectangle. */
export function wrap(
  ctx: CanvasRenderingContext2D,
  paper: Paper,
  text: string,
  face: Face,
  width: number,
  code = false,
) {
  ctx.font = family(paper, face)
  const lines: string[] = []
  for (const source of text.split('\n')) {
    if (!source) {
      lines.push('')
      continue
    }
    const parts = units(source)
    let start = 0
    while (start < parts.length) {
      let lo = start,
        hi = Math.min(parts.length, start + Math.max(28, Math.ceil((width / face.size) * 7)))
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (measure(ctx, parts.slice(start, mid).join(''), face) <= width - 2) lo = mid
        else hi = mid - 1
      }
      let end = Math.max(start + 1, lo)
      if (end < parts.length && !code && end - start > 2) {
        const room = end - start
        if (room >= 9 && parts.slice(start, end).some((c) => /\p{Script=Han}/u.test(c))) {
          const tail = parts.length - end
          if (tail < Math.min(6, room * 0.35)) {
            // Keep short Chinese sentence endings with the preceding clause.
            const floor = start + Math.floor(room * 0.48)
            const last = Math.min(end, parts.length - Math.min(6, Math.floor(room * 0.4)))
            end = last
            for (let i = last; i >= floor; i--)
              if (/[，。！？；、,]/.test(parts[i - 1])) {
                end = i
                break
              }
          } else {
            for (let i = end; i > start + room * 0.72; i--)
              if (/[。！？；]/.test(parts[i - 1])) {
                end = i
                break
              }
          }
        }
        if (word.test(parts[end]) && word.test(parts[end - 1])) {
          let j = end - 1
          while (j > start && word.test(parts[j - 1])) j--
          if (j > start && j - start >= (end - start) * 0.32) end = j
        }
        if (opening.test(parts[end - 1]) && end - start > 1) end--
        if (closing.test(parts[end]) && end - start > 2) {
          while (end - start > 1 && closing.test(parts[end - 1])) end--
          if (end - start > 1) end--
        }
      }
      const line = parts.slice(start, end).join('')
      lines.push(code ? line : line.trimEnd())
      start = end
      if (!code) while (parts[start] === ' ') start++
    }
  }
  return lines
}
