import type { Binding, ChatEntry, Thread } from '../core/types'
import type { Route } from '../engine/contracts'
import { taskHint } from '../core/task-mode'
import { supportedEffort } from '../engine/effort'

const retryable = new Set(['stream', 'timeout', 'network', 'generation', 'server'])
const noFileEffect = new Set(['calculate', 'update_progress', 'local_time'])

function independentOrShared(entry: ChatEntry) {
  return !!(
    entry.origin ||
    entry.sentBy ||
    entry.importedFrom ||
    entry.contextForeign ||
    entry.interrupted ||
    entry.windowTask ||
    entry.consultOnly ||
    entry.writing ||
    entry.writingResult ||
    entry.plan ||
    entry.planStep ||
    entry.supplementFor ||
    entry.onlyReply ||
    entry.attachments?.length ||
    entry.sharedFiles?.length ||
    entry.sharedWorks?.length ||
    (entry.web && entry.web !== 'off')
  )
}

/** Only the latest failed, local text request can be replayed here. Preserve
 * incomplete work for the normal Continue flow and keep the original binding. */
function failedText(thread: Thread, answer: ChatEntry, binding: Binding, route: Route) {
  const issue = answer.failure
  if (
    thread.origin ||
    thread.sourceUnavailable ||
    thread.knowledgeIds?.length ||
    thread.queueHold ||
    thread.entries.at(-1) !== answer ||
    answer.role !== 'assistant' ||
    answer.state !== 'failed' ||
    issue?.during !== 'model' ||
    (issue.retryAt && issue.retryAt > Date.now())
  )
    return
  if (
    answer.text.trim() ||
    answer.outputs?.length ||
    answer.artifacts?.length ||
    answer.drawing ||
    answer.aim ||
    answer.approval ||
    answer.questions?.length ||
    answer.materialRefs?.length ||
    answer.deliveryOffer ||
    independentOrShared(answer)
  )
    return
  const source = thread.entries.at(-2)
  if (
    !source ||
    source.role !== 'user' ||
    !source.text.trim() ||
    source.goal ||
    source.queueTarget ||
    independentOrShared(source)
  )
    return
  if (
    source.bindingId !== binding.id ||
    answer.model !== route.model ||
    answer.routeName !== binding.name ||
    source.requestProtocol !== route.protocol ||
    answer.requestProtocol !== route.protocol ||
    !source.mode ||
    source.mode !== answer.mode ||
    !source.effort ||
    source.effort !== answer.effort ||
    source.skill !== answer.skill ||
    source.freshTurn !== answer.freshTurn
  )
    return
  return source
}

export function lighterFileRequest(thread: Thread, answer: ChatEntry, binding: Binding, route: Route) {
  if (
    thread.project ||
    thread.workspace ||
    answer.mode !== 'execute' ||
    !answer.failure ||
    !retryable.has(answer.failure.kind) ||
    !supportedEffort(route).includes('low') ||
    answer.steps?.some((row) => row.status !== 'success' || !noFileEffect.has(row.name))
  )
    return
  const source = failedText(thread, answer, binding, route)
  if (source?.composerMode !== 'auto' || !source.effort || ['low', 'off'].includes(source.effort)) return
  const hint = taskHint(source.text)
  if (hint.direct && hint.format === 'files') return source
}

/** No silent replay. A user can request the same effort after an upstream
 * error before the first tool, with no grant of automatic project writes. */
export function originalTextRequest(thread: Thread, answer: ChatEntry, binding: Binding, route: Route) {
  if (
    thread.archived ||
    thread.remoteSpace ||
    thread.writingDesk ||
    thread.workspace?.access === 'write' ||
    answer.failure?.code !== 'server_error' ||
    answer.rounds?.length !== 1 ||
    answer.steps?.length
  )
    return
  return failedText(thread, answer, binding, route)
}
