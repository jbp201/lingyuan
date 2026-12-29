import type { MatchReply, MatchTask } from './match-job'
import { compareTables } from './match-engine'
import { assembleResult } from './match-output'
self.onmessage = ({ data: task }: MessageEvent<MatchTask>) => {
  let reply: MatchReply
  try {
    reply = { result: task.kind === 'compare' ? compareTables(task.input) : assembleResult(task) }
  } catch (reason) {
    reply = { error: reason instanceof Error ? reason.message : '未完成核对。' }
  }
  self.postMessage(reply)
}
