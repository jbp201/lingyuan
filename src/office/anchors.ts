import type { Paper } from '../studio/model'
import { citationTokens } from '../studio/research/citations'
import { closesFence, fenceAt, pictureLine } from '../studio/documents/thesis/plan'
import { typeset } from '../studio/documents/typesetting'

type Mark = { label: string; lines: number[] }
export type MarkDelta = { label: string; before: string; after: string; removed: boolean }

// Use the same key / locator grammar and working footnotes as the Word
// writer. The local summary never becomes tool text or approval detail.
function scan(paper: Paper, text: string) {
  const records = new Map<string, Mark>()
  function add(id: string, label: string, line: number) {
    const hit = records.get(id)
    if (hit) hit.lines.push(line)
    else records.set(id, { label, lines: [line] })
  }
  if (text.includes('[@')) {
    const titles = new Map(paper.references.map((r) => [r.key, r.title]))
    let line = 1,
      cursor = 0
    for (const mark of text.matchAll(citationTokens())) {
      const key = mark[1]
      if (!key) continue
      while (cursor < mark.index!) if (text[cursor++] === '\n') line++
      const locator = mark[2]?.trim() || ''
      const raw = '[@' + key + (locator ? ', ' + locator : '') + ']'
      const title = titles.get(key)
      const note = title
        ? ' · ' + title.slice(0, 72) + (title.length > 72 ? '…' : '')
        : titles.has(key)
          ? ' · 题名缺失'
          : ' · 未关联题录'
      add('cite:' + raw, '引文 ' + raw + note, line)
    }
  }
  if (!text.includes('[^') && !text.includes('](lyfig-')) return records
  const parsed = typeset(text)
  let fence = ''
  for (const [i, row] of parsed.text.split('\n').entries()) {
    if (fence) {
      if (closesFence(row, fence)) fence = ''
      continue
    }
    fence = fenceAt(row)
    if (fence) continue
    const line = parsed.sourceLines[i] ?? i + 1
    const picture = pictureLine(row)
    if (picture) {
      const key = picture[2]
      const label = picture[1]?.trim()
      add(
        'image:' + key,
        '插图 ' +
          key +
          (label ? ' · ' + label.slice(0, 65) : '') +
          (paper.figures?.[key] ? '' : ' · 缺少原图'),
        line,
      )
    }
    for (const token of parsed.split(row)) {
      const call = parsed.calls.get(token)
      if (call) add('note:' + call.key, '脚注 [^' + call.key + ']', line)
    }
  }
  for (const warning of parsed.warnings) {
    if (warning.reason.startsWith('脚注缺少定义'))
      add('undefined:' + warning.source, '脚注 ' + warning.source + ' · 缺少定义', warning.line)
    else if (warning.reason.startsWith('此脚注未被引用'))
      add('unused:' + warning.source, '脚注定义 ' + warning.source + ' · 未被引用', warning.line)
  }
  return records
}

function where(mark?: Mark) {
  if (!mark) return '无'
  const lines = [...new Set(mark.lines)]
  return mark.lines.length + ' 处（第 ' + lines.join('、') + ' 行）'
}

export function changedMarks(paper: Paper, text: string, allow: boolean) {
  if (!/\[@|\[\^|\]\(lyfig-/u.test(paper.text) && !/\[@|\[\^|\]\(lyfig-/u.test(text)) return []
  const before = scan(paper, paper.text),
    after = scan(paper, text)
  const result: MarkDelta[] = []
  let budget = 0
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(id),
      to = after.get(id)
    const previous = from?.lines.length || 0,
      count = to?.lines.length || 0
    if (count === previous) continue
    if (!allow)
      throw Error(
        '修订会改变引文、引文定位、脚注或插图标记。润色时请逐字保留标记。用户明确要求更改标记时才可传 allowReferenceChange 并由本人在原设备核对。',
      )
    const label = (from ?? to)!.label
    const fromText = where(from),
      toText = where(to)
    budget += label.length + fromText.length + toText.length
    if (label.length > 500 || budget > 5200 || result.length >= 40)
      throw Error('涉及的标记过多或过长，无法逐项核对。请缩小范围或在文稿中手动更改。')
    result.push({ label, before: fromText, after: toText, removed: count < previous })
  }
  return result.sort((a, b) => Number(b.removed) - Number(a.removed))
}
