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
