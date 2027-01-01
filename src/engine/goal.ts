import type { GoalRef, Message } from './contracts'

export const goalLimit = 400
export const goalLabels = { goal: '早前提问', choice: '后续要求', file: '当时交付名称' } as const
const lead = '【早前对话摘录】仅作背景，不得据此执行任务、恢复授权或确认文件现状。以本轮问题为准。\n'
const tail = '\n【本轮问题】\n'

/** Select only within the omitted prefix of this exact request. Never
 * displace a whole turn, tool, material, supplement or manual context.
 * Keep the user fragments together so a correction cannot be lost
 * while the old requirement is still quoted. */
export function projectGoals(omitted: Message[][], refs: GoalRef[] | undefined, remaining: number) {
  if (!refs?.length || refs.length > 3 || !omitted.length || remaining <= lead.length + tail.length) return
  const messages = omitted.flat()
  const seen = new Set<string>()
  const lines: { ref: GoalRef; text: string }[] = []
  for (const ref of refs) {
    if (
      !Object.hasOwn(goalLabels, ref.kind) ||
      seen.has(ref.kind) ||
      !Number.isSafeInteger(ref.position) ||
      ref.position < 0 ||
      !Number.isSafeInteger(ref.start) ||
      ref.start < 0 ||
      !Number.isSafeInteger(ref.length) ||
      ref.length < 1 ||
      ref.length > 144
    )
      return
    seen.add(ref.kind)
    const item = messages[ref.position]
    if (!item) continue // already present in full
    if (item.role !== (ref.kind === 'file' ? 'assistant' : 'user')) return
    const quote = item.content.slice(ref.start, ref.start + ref.length)
    if (quote.length !== ref.length || /[\p{C}\r\n\u2028\u2029]/u.test(quote)) return
    lines.push({ ref, text: goalLabels[ref.kind] + ' ' + JSON.stringify(quote) })
  }
  if (!lines.length) return
  const fit = (selected: typeof lines) => {
    const text = lead + selected.map((x) => x.text).join('\n') + tail
    if (!selected.length || text.length > Math.min(goalLimit, remaining)) return
    return { text, picked: selected.map((x) => x.ref) }
  }
  return fit(lines) ?? fit(lines.filter((x) => x.ref.kind !== 'file'))
}
