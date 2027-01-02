import type { Tool } from './contracts'
import type { FunctionCall } from './turn'
import { previewArguments } from './tools'
import { readWidth } from '../shared/read-queue'
import { check } from './common'

/** Only an explicit, non-interactive read can join the immediately preceding
 * reads. Repeated pages of one file retain model order. Invalid arguments
 * follow the usual single-call validation and reporting path. */
export function readCount(calls: readonly FunctionCall[], at: number, tools: ReadonlyMap<string, Tool>) {
  const keys = new Set<string>()
  for (let i = at; i < calls.length && i < at + readWidth; i++) {
    const call = calls[i],
      tool = tools.get(call.name)
    if (!tool?.readKey || tool.risk !== 'read' || tool.prepare) break
    try {
      const key = tool.readKey(previewArguments(call, tool))
      if (!key || keys.has(key)) break
      keys.add(key)
    } catch {
      break
    }
  }
  return Math.max(1, keys.size)
}

export async function orderedReads<T>(
  count: number,
  signal: AbortSignal,
  start: (index: number) => Promise<T>,
) {
  const started: Promise<T>[] = []
  for (let offset = 0; offset < count && !signal.aborted; offset++) {
    try {
      started.push(start(offset))
    } catch (error) {
      started.push(Promise.reject(error))
      break
    }
  }
  const records = await Promise.allSettled(started)
  check(signal)
  return records.map((record) => {
    if (record.status === 'rejected') throw record.reason
    return record.value
  })
}
