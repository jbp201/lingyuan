import { maxChars, maxPassages, type Division, type Passage } from './model'

// Protect complete expressions before looking for line breaks or splitting long passages.
// Each rule also covers literal user text resembling one of our temporary placeholders.
const patterns = [
  /```[\s\S]*?```|~~~[\s\S]*?~~~/,
  /`[^`\n]+`/,
  /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/,
  /\\begin\{(?:equation|align|aligned|gather|multline|displaymath|cases)\*?\}[\s\S]{0,9000}?\\end\{(?:equation|align|aligned|gather|multline|displaymath|cases)\*?\}/,
  /\$(?!\s)(?:\\.|[^\\$\n])+\$/,
  /\\(?:cite\w*|eqref|ref|label|url|footnote)(?:\[[^\]\n]*\])?\{[^}\n]*\}/,
  /\[\[p\d+_\d+\]\]|\[(?:@|\^)[^\]\n]{1,600}\]/,
  /\[\s*\d[\d,\s，、;；–—\-]*\]|【\s*\d[\d,\s，、;；–—\-]*】/,
  /[（(][A-Z\p{Script=Han}][^()（）\n]{0,80}?[，,]\s*(?:18|19|20)\d{2}[a-z]?[^()（）\n]{0,100}[）)]/u,
  /https?:\/\/[^\s<>"'）。，]+|10\.\d{4,9}\/[^\s<>"'）。，]+/,
  /〔插图〕|data:image\/[\w.+-]+;base64,[\w+/=]+|\b[\w.+-]{1,100}@[\w.-]{1,128}\.[a-zA-Z]{2,}\b/,
]
const protectedText = new RegExp(patterns.map((rule) => rule.source).join('|'), 'gu')
export function termSurface(source: string) {
  // Preserve character offsets for the glossary highlighter, without matching inside math or citations.
  return source.replace(protectedText, (value) => ' '.repeat(value.length))
}
export function marksDiffer(source: string, target: string) {
  let from = 0
  for (const [text] of source.matchAll(protectedText)) {
    const at = target.indexOf(text, from)
    if (at < 0) return true
    from = at + text.length
  }
  return false
}
export const marker = (id: string, index: number) => `[[${id}_${index + 1}]]`

export function mask(source: string, id: string) {
  const tokens: string[] = []
  const text = source.replace(protectedText, (value) => {
    const key = marker(id, tokens.length)
    tokens.push(value)
    return key
  })
  const prose = text.replace(/\[\[p\d+_\d+\]\]/g, ' ')
  return { text, tokens, prose, keep: !/[\p{L}]/u.test(prose) }
}

export function unmask(value: string, id: string, tokens: string[]) {
  let index = 0
  let invalid = false
  const result = value.replace(/\[\[p\d+_\d+\]\]/g, (key) => {
    if (marker(id, index) !== key) invalid = true
    return tokens[index++] ?? ''
  })
  return invalid || index !== tokens.length ? undefined : result
}

export type Section = { text: string; page?: number; ocr?: boolean }
const chunk = 1200
const heading =
  /^(?:#{1,6}\s|[-*•]\s|\d+[.)、]\s*|(?:Abstract|Keywords?|References)\b|摘要|关键词|参考文献)/i
function split(text: string, mode: Division) {
  const atoms = [...text.matchAll(protectedText)]
  const inside = new Uint32Array(text.length + 1)
  atoms.forEach((m, i) => inside.fill(i + 1, m.index + 1, m.index + m[0].length))
  const cuts: number[] = []
  let lineStart = 0
  for (const match of text.matchAll(/\r?\n(?:[ \t]*\r?\n)*/g)) {
    const at = match.index
    const after = at + match[0].length
    const line = text.slice(lineStart, at).trim()
    lineStart = after
    if (inside[at]) continue
    const next = text.slice(after, after + 40).trimStart()
    if (
      mode === 'line' ||
      match[0].indexOf('\n') !== match[0].lastIndexOf('\n') ||
      (mode === 'smart' &&
        (heading.test(line) || heading.test(next) || /[.!?。？！：:][”"')）\]]?$/.test(line)))
    )
      cuts.push(at)
  }
  cuts.push(text.length)
  const ranges: [number, number][] = []
  let start = 0
  for (const end of cuts) {
    while (start < end) {
      while (start < end && /\s/.test(text[start])) start++
      if (start >= end) break
      let until = end
      if (end - start > chunk) {
        until = start + chunk
        const segment = text.slice(start, until)
        const boundary = [...segment.matchAll(/[。！？；]|[.?!;]\s|\n/g)].at(-1)
        const last = boundary ? boundary.index + boundary[0].length : segment.lastIndexOf(' ')
        if (last >= chunk / 2) until = start + last
        if (/[\uDC00-\uDFFF]/.test(text[until])) until--
        const atom = atoms[inside[until] - 1]
        if (atom) until = atom.index > start ? atom.index : atom.index + atom[0].length
      }
      if (until - start > 9000) throw new Error('有一段公式或代码过长，请缩短后再导入。')
      ranges.push([start, until])
      if (ranges.length > maxPassages)
        throw new Error(`单篇最多 ${maxPassages} 段，请减少内容或按空行分段。`)
      start = until
    }
  }
  return ranges
}

export function passages(sections: Section[], mode: Division): Passage[] {
  const rows: Passage[] = []
  let size = 0
  for (const { text, page, ocr } of sections) {
    size += text.length
    if (size > maxChars) throw new Error('单篇原文最多 18 万字符，请减少页数或分篇导入。')
    // Strip images before chunking so a long data URI can never spill into the next paragraph.
    const visible = text.replace(
      /!\[[^\]\n]{0,512}\]\([^)\n]*\)|data:image\/[\w.+-]+;base64,[\w+/=]+/g,
      (image) => '〔插图〕'.padEnd(image.length, ' '),
    )
    let line = 1,
      scanned = 0
    for (const [offset, end] of split(visible, mode)) {
      while (scanned < offset) if (text[scanned++] === '\n') line++
      const raw = visible.slice(offset, end).trimEnd()
      const original = raw.replace(/〔插图〕 +/g, '〔插图〕 ')
      if (!original) continue
      const { keep } = mask(original, 'p1')
      rows.push({ original, length: raw.length, offset, line, page, ocr, keep, target: '' })
      if (rows.length > maxPassages) throw new Error(`单篇最多 ${maxPassages} 段，请减少页数或分篇导入。`)
    }
  }
  return rows
}

export function correctSource(row: Passage, correction: string): Passage {
  const text = correction.trim()
  if (!text || text === (row.correction ?? row.original)) return row
  return {
    ...row,
    correction: text === row.original ? undefined : text,
    keep: mask(text, 'p1').keep,
    reviewed: false,
    failure: undefined,
    candidate: undefined,
  }
}
