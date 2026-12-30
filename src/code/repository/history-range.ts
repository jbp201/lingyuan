/** A contiguous excerpt of the visible comparison only. These line counts
 * are for review and citation. No patch from here is ever applied to Git. */
export type ReviewRange = { anchor: number; end?: number }

export function historyExcerpt(lines: string[], left: number, right: number, range: ReviewRange) {
  const first = Math.min(range.anchor, range.end ?? range.anchor)
  let last = Math.max(range.anchor, range.end ?? range.anchor)
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last >= lines.length)
    throw Error('请在当前片段重新选择行号。')
  if (lines[last + 1]?.startsWith('\\')) last++
  for (const line of lines.slice(0, first)) {
    if (line.startsWith('-') || line.startsWith(' ')) left++
    if (line.startsWith('+') || line.startsWith(' ')) right++
  }
  const part = lines.slice(first, last + 1)
  const a = part.filter((s) => s.startsWith(' ') || s.startsWith('-')).length
  const b = part.filter((s) => s.startsWith(' ') || s.startsWith('+')).length
  if (!a && !b) throw Error('请先选中有内容的差异行。')
  const before = a ? left : Math.max(0, left - 1)
  const after = b ? right : Math.max(0, right - 1)
  return ['@@ -' + before + ',' + a + ' +' + after + ',' + b + ' @@', ...part].join('\n')
}
