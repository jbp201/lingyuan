import { actionLabel, displayStep, localReadLabel, states } from '../activity/labels'
import type { ChatEntry, Thread, SearchTarget, MessageField } from '../core/types'
import { maskText } from '../shared/credential-preview'

export type { MessageField }
export const fields: Record<MessageField, string> = {
  all: '常规搜索',
  text: '消息和文件',
  action: '工具调用',
  model: '模型与技能',
  thought: '思考记录',
}

export type DetailHit = {
  kind: 'action' | 'model' | 'thought'
  text: string
  terms: string
  target?: SearchTarget
}
const cache = new WeakMap<ChatEntry, DetailHit[]>()

function visibleDetails(entry: ChatEntry) {
  const list: DetailHit[] = []
  for (const [index, step] of (entry.steps ?? []).entries()) {
    if (!displayStep(step, false) || step.name.startsWith('computer_')) continue
    const label = localReadLabel(step) ?? actionLabel(step.name)
    const summary = step.summary?.trim()
    const line = maskText(
      [label, summary && summary !== label && summary !== step.name ? summary : '', states[step.status]]
        .filter(Boolean)
        .join(' · '),
    )
    const terms = [line, actionLabel(step.name), step.name, step.status === 'error' ? '失败 出错' : '']
      .join(' ')
      .toLowerCase()
    list.push({
      kind: 'action',
      text: line,
      terms,
      target: { entry: entry.id, type: 'step', index, step: step.id },
    })
  }
  const model = maskText([...new Set([entry.model, entry.skillName].filter(Boolean))].join(' · '))
  if (model) list.push({ kind: 'model', text: model, terms: model.toLowerCase() })
  return list
}

/** Only index labels the user can read. Never copy tool arguments, file
 * contents, raw service responses or paired-device details into the index. */
export function detailHits(thread: Thread, entry: ChatEntry, field: MessageField, words: string[]) {
  if (
    field === 'text' ||
    entry.role !== 'assistant' ||
    entry.windowTask ||
    entry.importedFrom ||
    entry.origin ||
    entry.contextForeign ||
    thread.origin ||
    thread.originNode ||
    thread.remoteSpace ||
    (field === 'all' && !words.length)
  )
    return []
  if (field === 'thought') {
    // Opt-in per search. The provider's visible text stays out of the shared cache.
    if (!entry.thinking || !words.length) return []
    const text = maskText(entry.thinking)
    const terms = text.toLowerCase()
    if (!words.every((word) => terms.includes(word))) return []
    const row: DetailHit = { kind: 'thought', text, terms, target: { entry: entry.id, type: 'thought' } }
    return [row]
  }
  let rows = cache.get(entry)
  if (!rows) {
    rows = visibleDetails(entry)
    if (entry.state === 'done' || entry.state === 'failed' || entry.state === 'stopped')
      cache.set(entry, rows)
  }
  return rows.filter(
    (row) => (field === 'all' || row.kind === field) && words.every((word) => row.terms.includes(word)),
  )
}
