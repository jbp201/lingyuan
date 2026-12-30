import type { ChatEntry, Thread } from '../../core/types'
import { priorRequest } from '../../core/recovery'
import { protectedTurn } from '../../conversation-context/policy'

export function localAnswer(thread: Thread, entry: ChatEntry) {
  if (
    !thread.workspace ||
    thread.origin ||
    thread.originNode ||
    thread.remoteSpace ||
    thread.needsShare ||
    thread.sourceUnavailable ||
    entry.role !== 'assistant' ||
    entry.state !== 'done' ||
    !Array.isArray(entry.steps) ||
    !entry.steps.length ||
    entry.steps.some((s) => !s || typeof s.name !== 'string') ||
    !entry.steps.some(
      (s) =>
        s.status === 'success' &&
        s.risk === 'read' &&
        s.reference &&
        (s.name === 'read_file' || s.name === 'search_files' || s.name === 'code_lookup'),
    ) ||
    protectedTurn(entry)
  )
    return false
  const question = priorRequest(thread, entry)
  return (
    !!question &&
    !protectedTurn(question) &&
    !question.planStep &&
    question.state !== 'queued' &&
    question.mode !== 'chat' &&
    !question.attachments?.some((item) => item.analysis || item.work || item.sourceVersion)
  )
}
