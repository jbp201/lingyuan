import type { ChatEntry, Thread } from '../../core/types'
import type { AuditEntry } from '../../engine/contracts'
import { priorRequest } from '../../core/recovery'
import { protectedTurn } from '../../conversation-context/policy'
import { projectOf } from '../read-records/parse'
import { reported, supportedIssue, version } from './versions'
import { mayOfferTasks } from './protocol'

export type TaskRecordProps = { thread: Thread; entry: ChatEntry; step: AuditEntry }
export type TaskReturn = { id: string; reference?: string; index: number; line: number; column: number }

export function onDevice(thread: Thread, entry: ChatEntry) {
  const q = priorRequest(thread, entry)
  return (
    !thread.origin &&
    !thread.originNode &&
    !thread.remoteSpace &&
    !thread.needsShare &&
    !thread.sourceUnavailable &&
    entry.role === 'assistant' &&
    !protectedTurn(entry) &&
    !!q &&
    !protectedTurn(q)
  )
}

// Never interpret a model answer or an inline location as a diagnostic.
// An older record without a file proof may only preview the project that
// the user confirms. Reject evidence that points to a different folder.
export function taskPosition({ thread, entry, step }: TaskRecordProps, index: number) {
  const project = thread.workspace?.id
  const request = priorRequest(thread, entry)
  if (
    !version(project) ||
    !onDevice(thread, entry) ||
    !request ||
    request.mode !== 'execute' ||
    request.state === 'queued' ||
    !mayOfferTasks(thread, request) ||
    (entry.state !== 'done' && entry.state !== 'failed') ||
    !entry.steps?.includes(step)
  )
    return
  if (step.taskFiles !== undefined) {
    if (step.taskFiles?.project !== project) return
  } else {
    for (const record of entry.steps) {
      const known =
        record.taskFiles?.project ??
        projectOf(record) ??
        (record.name === 'code_lookup'
          ? /^code-1:([a-f0-9]{64}):/i.exec(record.reference ?? '')?.[1]
          : undefined)
      if (known && known !== project) return
    }
  }
  const issue = reported(step)?.[index]
  return issue && supportedIssue(issue) ? issue : undefined
}

export function returnable(thread: Thread, entry: ChatEntry, task: TaskReturn, path: string) {
  const step = entry.steps?.find((s) => s.id === task.id && s.reference === task.reference)
  const position = step && taskPosition({ thread, entry, step }, task.index)
  return position?.path === path && position.line === task.line && position.column === task.column
}
