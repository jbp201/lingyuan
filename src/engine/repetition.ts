import type { FunctionCall } from './turn'
import type { Feedback } from './wire'

function ordered(source: string) {
  // Large writes are cheap to compare literally. Normal tool calls can have
  // the same JSON object in a different property order. Preserve array order.
  if (source.length > 16384) return source
  try {
    return JSON.stringify(JSON.parse(source || '{}'), (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1)))
    })
  } catch {
    return source
  }
}

/** One run only. Advice is returned to the model alongside the existing
 * tool result. Never changes the actual receipt, approval or retry policy. */
export function watchRepetition() {
  let previous: { name: string; args: string; result: string; ok: boolean; count: number } | undefined
  return (call: FunctionCall, reply: Feedback) => {
    if (call.name === 'ask_user') {
      previous = undefined
      return reply
    }
    if (call.name === 'update_progress') return reply
    const args = ordered(call.arguments)
    const count =
      previous &&
      previous.name === call.name &&
      previous.args === args &&
      previous.result === reply.text &&
      previous.ok === reply.ok
        ? previous.count + 1
        : 1
    previous = { name: call.name, args, result: reply.text, ok: reply.ok, count }
    if (count !== 3 && count !== 5 && count !== 8 && (count < 12 || count % 4 !== 0)) return reply
    const notice =
      '灵元提示：同一工具、参数和返回内容已连续重复 ' +
      count +
      ' 次。请先使用刚才的结果。若没有进展，换一种做法或向用户说明阻碍。不要重复已生效的操作。'
    return { ...reply, text: reply.text + '\n\n[' + notice + ']' }
  }
}

const boundedQueries = new Set([
  'read_material',
  'read_file',
  'search_files',
  'list_files',
  'code_lookup',
  'check_syntax',
  'git_history',
  'git_status',
  'git_diff',
  'git_remotes',
  'git_worktrees',
])
type Probe = { query: string; result: string; ok: boolean }

function query(call: FunctionCall) {
  if (!boundedQueries.has(call.name) || call.arguments.length > 4096) return
  return call.name + '\0' + ordered(call.arguments)
}

/** Detect a repeated local read or a small cycle of identical code reads.
 * Do not treat two pages, a changed result, legitimate command polling or
 * a fresh user instruction as repetition. This state lives only in one run. */
export function observeReads() {
  const batches: Probe[][] = []
  let repeats = 0
  function clear() {
    repeats = 0
    batches.length = 0
  }
  function keys(calls: FunctionCall[]) {
    return calls.filter((c) => c.name !== 'update_progress').map(query)
  }
  return {
    clear,
    blocked(calls: FunctionCall[]) {
      if (repeats < 2) return false
      const next = keys(calls)
      return next.length > 0 && next.every((k) => k && batches.some((b) => b.some((r) => r.query === k)))
    },
    examine(calls: FunctionCall[], feedback: Feedback[]) {
      const parts: Probe[] = []
      let length = 0
      for (const [i, c] of calls.entries()) {
        if (c.name === 'update_progress') continue
        const key = query(c),
          answer = feedback[i]
        if (!key || !answer || parts.length >= 10 || (length += answer.text.length) > 48000) {
          clear()
          return
        }
        parts.push({ query: key, result: answer.text, ok: answer.ok })
      }
      if (!parts.length) return
      const repeated = parts.every((next) =>
        batches.some((b) =>
          b.some((old) => next.query === old.query && next.result === old.result && next.ok === old.ok),
        ),
      )
      repeats = repeated ? repeats + 1 : 0
      batches.push(parts)
      if (batches.length > 4) batches.shift()
      if (!repeats) return
      return repeats === 1
        ? '本次只读查询没有新信息。请使用已返回的结果，不要再次查询相同范围。'
        : '查询已连续重复。请现在用已有证据完成答复，明确未核实的部分。只有需要新证据时才查询不同范围。再次提出同样的查询将停止本轮。'
    },
  }
}
