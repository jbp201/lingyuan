import type { LayoutToken, TextLayout } from '../../platform/contracts'

/** Ratios relative to the corrected page. The OCR engine may have downscaled the bitmap. */
export interface Run {
  text: string
  left: number
  top: number
  width: number
  height: number
  confidence?: number
  weakest?: number
}
type Word = Pick<LayoutToken, 'text' | 'x0' | 'x1' | 'y0' | 'y1' | 'confidence'>
const midY = (word: Word) => (word.y0 + word.y1) / 2
const height = (word: Word) => word.y1 - word.y0

function tokensByWord({ tokens, width, height }: TextLayout) {
  const words: Word[] = []
  let last: LayoutToken | undefined
  for (const token of tokens) {
    // Preserve the source's glyph order within a word (including punctuation). Ignore
    // formatting controls. A visual line is determined from the coordinates below.
    const text = token.text.replace(/[\p{Cc}\p{Cf}\uFE0E\uFE0F]/gu, '')
    const x0 = Math.max(0, token.x0),
      x1 = Math.min(width, token.x1)
    const y0 = Math.max(0, token.y0),
      y1 = Math.min(height, token.y1)
    if (!text || !(x0 < x1 && y0 < y1)) continue
    const word = words.at(-1)
    if (word && last && last.word === token.word) {
      word.text += text
      word.x0 = Math.min(x0, word.x0)
      word.x1 = Math.max(x1, word.x1)
      word.y0 = Math.min(y0, word.y0)
      word.y1 = Math.max(y1, word.y1)
    } else words.push({ text, x0, x1, y0, y1, confidence: token.confidence })
    last = token
  }
  return words.filter((w) => w.text.trim().length > 0)
}

function join(left: string, right: string, gap: number) {
  if (/\s$/u.test(left) || /^\s/u.test(right) || gap <= 0.1) return ''
  if (/[\p{Script=Han}、。，“「（《]$/u.test(left) && /^[\p{Script=Han}、。；：，）”」》]/u.test(right))
    return ''
  if (/[¥￥$+\d.,−-]$/u.test(left) && /^[\d.,%％]/u.test(right) && gap < 0.5) return ''
  if (/^[，。！：？、；”）»%.,;:!?)]/u.test(right)) return ''
  return ' '
}

export function readingOrder(layout: TextLayout): Run[] {
  if (!(layout.width > 0 && layout.height > 0) || !Number.isFinite(layout.width + layout.height))
    throw new Error('无效的识别尺寸。')
  const words = tokensByWord(layout).sort((a, b) => midY(a) - midY(b))
  const lines: { center: number; h: number; words: Word[] }[] = []
  for (const word of words) {
    const y = midY(word),
      h = height(word)
    const previous = lines.at(-1)
    if (previous && y - previous.center <= Math.max(h, previous.h) * 0.48) {
      const count = previous.words.push(word)
      previous.center += (y - previous.center) / count
      previous.h += (h - previous.h) / count
    } else lines.push({ center: y, h, words: [word] })
  }

  const runs: Run[] = []
  for (const line of lines) {
    const ordered = line.words.sort((a, b) => a.x0 - b.x0)
    let text = '',
      confidence = 0,
      weakest = 1,
      length = 0,
      start = 0,
      end = 0
    const top = Math.max(0, line.center - line.h / 2)
    function flush() {
      const value = text.trim()
      if (value && end > start)
        runs.push({
          text: value,
          confidence: Number.isFinite(confidence) ? confidence / length : undefined,
          weakest: Number.isFinite(weakest) ? weakest : undefined,
          left: start / layout.width,
          top: top / layout.height,
          width: (end - start) / layout.width,
          height: Math.min(line.h, layout.height - top) / layout.height,
        })
      text = ''
      confidence = length = 0
      weakest = 1
    }
    for (const word of ordered) {
      const gap = (word.x0 - end) / line.h
      // Keep distant fields independent so a search hit in one column never spans the page.
      if (text && gap > 1.05) flush()
      if (text) text += join(text, word.text, gap)
      else {
        start = word.x0
        end = start
      }
      text += word.text
      length += word.text.length
      confidence += (word.confidence ?? NaN) * word.text.length
      weakest = Math.min(weakest, word.confidence ?? NaN)
      end = Math.max(end, word.x1)
    }
    flush()
  }
  return runs
}
