import type { Binding, ChatEntry, Thread } from '../core/types'
import type { Route } from '../engine/contracts'
import { taskHint } from '../core/task-mode'
import { supportedEffort } from '../engine/effort'

const retryable = new Set(['stream', 'timeout', 'network', 'generation'])
const noFileEffect = new Set(['calculate', 'update_progress', 'local_time'])

/** Only a final failed local file request can be sent again here. A received
 * draft, a partial answer or any unresolved action belongs to Continue. */
export function lighterFileRequest(thread: Thread, answer: ChatEntry, binding: Binding, route: Route) {
  if (
    thread.origin ||
    thread.sourceUnavailable ||
    thread.project ||
    thread.workspace ||
    thread.knowledgeIds?.length ||
    thread.queueHold ||
    thread.entries.at(-1) !== answer ||
    answer.state !== 'failed' ||
    answer.role !== 'assistant' ||
    answer.mode !== 'execute' ||
    !answer.failure ||
    answer.failure.during !== 'model' ||
    !retryable.has(answer.failure.kind) ||
    (answer.failure.retryAt && answer.failure.retryAt > Date.now()) ||
    answer.text.trim() ||
    answer.outputs?.length ||
    answer.artifacts?.length ||
    answer.drawing ||
    answer.aim ||
    answer.questions?.length ||
    answer.materialRefs?.length ||
    answer.deliveryOffer ||
    answer.sharedFiles?.length ||
    answer.approval ||
    answer.interrupted ||
    answer.steps?.some((row) => row.status !== 'success' || !noFileEffect.has(row.name)) ||
    answer.model !== route.model ||
    answer.routeName !== binding.name ||
    answer.requestProtocol !== route.protocol ||
    !supportedEffort(route).includes('low')
  )
    return

  const source = thread.entries.at(-2)
  if (
    !source ||
    source.role !== 'user' ||
    source.mode !== 'execute' ||
    source.composerMode !== 'auto' ||
    source.bindingId !== binding.id ||
    source.requestProtocol !== route.protocol ||
    source.goal ||
    source.queueTarget ||
    !source.text.trim() ||
    !source.effort ||
    ['low', 'off'].includes(source.effort) ||
    answer.effort !== source.effort ||
    source.skill !== answer.skill
  )
    return
  if (
    [source, answer].some(
      (e) =>
        e.sentBy ||
        e.origin ||
        e.windowTask ||
        e.consultOnly ||
        e.contextForeign ||
        e.interrupted ||
        e.writing ||
        e.plan ||
        e.planStep ||
        e.onlyReply ||
        e.supplementFor ||
        e.attachments?.length ||
        (e.web && e.web !== 'off'),
    )
  )
    return
  const hint = taskHint(source.text)
  if (hint.direct && hint.format === 'files') return source
}
