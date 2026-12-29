import type { PivotReply, PivotTask } from './pivot-job'
import { buildPivot } from './pivot'

self.onmessage = ({ data: task }: MessageEvent<PivotTask>) => {
  let reply: PivotReply
  try {
    const { book, recipe, ...data } = buildPivot(task.book, task.sourceIndex, task.recipe)
    reply = { data }
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : '无法计算报表。' }
  }
  self.postMessage(reply)
}
