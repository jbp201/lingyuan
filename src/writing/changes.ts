import { compareText, applyChanges, type Change } from '../studio/documents/review/compare'
import { anchorAt, anchored, reviewOf, sourceLine } from '../studio/documents/review/notes'
import type { Paper, Work } from '../studio/model'
import type { Pair, WritingTarget, Direction } from './contracts'

export function targetFor(
  work: Work<Paper>,
  start: number,
  text: string,
  direction: Direction,
): WritingTarget {
  const { before, after } = anchorAt(work.content.text, start, text.length)
  return { id: work.id, revision: work.revision, start, before, after, direction }
}
export function resolveSpot(work: Work<Paper>, { target, quote }: Pair) {
  if (work.id !== target.id) return
  const text = work.content.text
  if (work.revision === target.revision && anchored(text, { ...target, quote }))
    return { start: target.start, moved: false }
  // Use the original context on both sides, not just the first copy of a
  // repeated sentence. A changed or ambiguous passage needs fresh review.
  const sample = target.before + quote + target.after
  const at = text.indexOf(sample)
  if (at < 0 || text.indexOf(sample, at + 1) >= 0) return
  return { start: at + target.before.length, moved: true }
}
export function proposalText(value: string) {
  const text = value.replace(/\r\n?/g, '\n').trim()
  const fence = /^```(?:md|markdown|text|plaintext)?\s*\n([\s\S]+?)\n```$/i.exec(text)
  return fence ? fence[1] : text
}
export function comparePiece(quote: string, candidate: string) {
  try {
    const changes = compareText(quote, candidate)
    if (changes.length <= 160) return changes
  } catch {
    /* Still allow a full-passage comparison. */
  }
  return [{ start: 0, line: 1, before: quote, after: candidate }]
}
export function revisePiece(paper: Paper, start: number, quote: string, changes: Change[]) {
  if (paper.text.slice(start, start + quote.length) !== quote) throw Error('选段已变化，请重新核对。')
  const matched = changes.map((change) => ({ ...change, start: change.start + start }))
  return applyChanges(paper, paper.text, matched)
}
export function selectionPreview(original: string, selected: Change[]) {
  let offset = 0
  const output: string[] = []
  for (const change of selected) {
    output.push(original.slice(offset, change.start), change.after)
    offset = change.start + change.before.length
  }
  return output.join('') + original.slice(offset)
}

function differs(before: string, after: string, format: RegExp) {
  const tokens = (v: string) => v.match(format) || []
  return JSON.stringify(tokens(before)) !== JSON.stringify(tokens(after))
}
export function notices(paper: Paper, start: number, quote: string, replacement: string) {
  const list: string[] = []
  if (
    differs(quote, replacement, /[+±−\-－]?[0-9０-９]+(?:[.,:][0-9０-９]+)*(?:[eE][+−\-]?\d+)?(?:[%％‰])?/g)
  )
    list.push('数字或百分号的内容或顺序有变化，请核对正负号、年份和小数点。')
  const units = (s: string) =>
    Array.from(
      s.matchAll(
        /[0-9０-９]\s*(°[FC]|℃|℉|[μµmkMGTu]?(?:g|L|l|m|V|W|A|Pa|Hz|J|mol|s|B)(?:[²³]|[23])?(?:\/[μµmk]?[gLsml])?|ms|h|kg|mmHg|毫[克升米秒]|微[克升米秒]|千[克米瓦]|公斤|克|吨|升|米|毫安|秒|小时|分钟|天|元|万元|亿元|%|％|‰)(?![a-zA-Z])/g,
      ),
      (m) => m[1].replace('％', '%').replace('µ', 'μ'),
    )
  if (JSON.stringify(units(quote)) !== JSON.stringify(units(replacement)))
    list.push('数值后的常用单位发生变化，请对照原始记录。')
  if (differs(quote, replacement, /\[(?:@|\^)[^\]\n]+\]|!?\[[^\]\n]*\]\([^)\n]+\)|\{\{[^}\n]+\}\}/g))
    list.push('引文、脚注或插图等标记有变化，请核对原位置。')
  if (differs(quote, replacement, /\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g))
    list.push('数学公式有变化，请复核符号和上下标。')
  if (!replacement.trim()) list.push('所选改动会删除整段文字。')
  const count = reviewOf(paper).threads.filter(
    (t) =>
      !t.anchor.detached &&
      t.anchor.start < start + quote.length &&
      t.anchor.start + t.anchor.quote.length > start,
  ).length
  if (count) list.push('原段涉及 ' + count + ' 条批注，修改后请到「审阅」核对定位。')
  return list
}

export function lineOf(paper: Paper, start: number) {
  return '第 ' + sourceLine(paper.text, start) + ' 行'
}
