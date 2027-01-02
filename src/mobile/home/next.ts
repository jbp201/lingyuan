import type { ChatEntry, Data, Thread, UiState } from '../../core/types'
import type { DraftItem } from '../../core/drafts'
import { busy } from '../../core/runner'
import { pendingQuestion } from '../../core/questions'
import { recoveryItem } from '../../recovery/model'
import type { HubState } from '../../sync/coordinator'
import type { PlanLink } from '../../sync/plan-ledger'
import { peerKey, type Peer, type PeerRef } from '../../sync/wire'
import { sameTask, sourceKey, visibleThreads } from '../../sync/paths'
import { waitingFor } from '../../sync/dispatch'
import { gitLocalOnly } from '../../code/repository/agent/names'
import { npmReview } from '../../code/project-tasks/protocol'
import { pythonLocalOnly } from '../../code/python-project/agent/names'
import { deliveryTool } from '../../sync/files/source'

type Action = {
  entry?: string
  key: string
  route?: string
  from?: Peer['platform']
  channel?: Peer['channel']
  pinned?: boolean
  at: number
} & (
  | { kind: 'question' | 'review' | 'draft'; thread: string; created: number }
  | { kind: 'saved'; thread?: never; created?: never; files: number }
)

export function canResume(view: UiState, defaults: Data['defaultMode']) {
  return (
    view.page === 'home' &&
    !view.thread &&
    !view.project &&
    !view.nextWorkspace &&
    !view.draft &&
    !view.attachments.length &&
    !view.knowledgeIds?.length &&
    !view.skillId &&
    !view.nextBinding &&
    !view.effort &&
    !view.localOnly &&
    view.mode === defaults &&
    (!view.web || view.web === 'off')
  )
}

function draftFor(threads: Thread[], drafts: DraftItem[]): Action | undefined {
  // New chat puts the previous composer aside. Offer only the latest such
  // draft, and leave private or specially configured drafts in the shelf.
  const last = drafts[0]
  if (last && !last.thread && last.key.startsWith('draft-')) {
    const v = last.value
    if (
      !v.localOnly &&
      !v.project &&
      !v.nextWorkspace &&
      !v.nextBinding &&
      !v.knowledgeIds?.length &&
      !v.skillId &&
      !v.effort &&
      (!v.web || v.web === 'off') &&
      v.mode !== 'execute' &&
      (v.draft.trim() || v.attachments.length)
    )
      return { kind: 'saved', key: last.key, files: v.attachments.length, at: last.when }
  }
  const local = new Map(threads.filter((t) => !t.origin).map((t) => [t.id, t]))
  for (const draft of drafts) {
    // Only the canonical draft of an existing local conversation can be
    // opened without moving, merging, or replacing another draft.
    if (
      !draft.thread ||
      draft.key !== draft.thread ||
      draft.value.localOnly ||
      (!draft.value.draft.trim() && !draft.value.attachments.length)
    )
      continue
    const t = local.get(draft.thread)
    if (t && !busy(t) && !recoveryItem(t)) {
      return { kind: 'draft' as const, thread: t.id, created: t.created, key: draft.key, at: draft.when }
    }
  }
}

function localOnly(name: string) {
  return (
    name.startsWith('computer_') ||
    gitLocalOnly(name) ||
    pythonLocalOnly(name) ||
    deliveryTool(name) ||
    name === 'analyze_table' ||
    name === 'query_tasks' ||
    name === 'search_project_chats' ||
    name === 'consult_team'
  )
}

export function phoneNext(
  { threads, syncConversations, sync }: Pick<Data, 'threads' | 'syncConversations' | 'sync'>,
  { loaded, peers, requests, reports }: Pick<HubState, 'loaded' | 'peers' | 'requests' | 'reports'>,
  plans: PlanLink[],
  drafts?: DraftItem[],
  notice?: string,
) {
  const eligible = new Map(
    peers.filter((p) => loaded && p.linkId && (p.channel === 'lan' || sync)).map((p) => [peerKey(p), p]),
  )
  const paired = (link: PeerRef) => (link.linkId ? eligible.get(peerKey(link)) : undefined)
  const handoffs = syncConversations ? requests.filter((r) => paired(r.peer)?.permission.share).length : 0
  // A calendar link has its own explicit invitation, independent of chat sharing.
  const calendars = plans.filter(
    (l) =>
      (l.phase === 'invite' || (l.conflict && l.phase !== 'closed' && l.phase !== 'declined')) &&
      paired(l.peer),
  ).length
  const omit = new Set<string>()
  const freshest = new Map<string, number>()
  const open = new Map<Thread, ChatEntry>()
  const deferred = notice ? threads.find((t) => t.id === notice) : undefined
  // Check exact links before deduplicating. Never let an older, online
  // channel resurrect a review already completed on another channel.
  const current = threads.filter((t) => {
    if (t.archived) return false
    if (
      t.private ||
      t.sourceUnavailable ||
      t.needsShare ||
      (t.origin && (!syncConversations || !t.origin.originalId || !paired(t.origin)?.permission.share))
    ) {
      omit.add(t.id)
      return false
    }
    const source = sourceKey(t)
    if (source) freshest.set(source, Math.max(freshest.get(source) ?? 0, t.originAt ?? 0))
    const active = busy(t)
    if (active?.state === 'review') {
      open.set(t, active)
      omit.add(t.id)
    }
    return true
  })
  const latest = current.filter((t) => {
    const source = sourceKey(t)
    return !source || (t.originAt ?? 0) === freshest.get(source)
  })
  let first: Action | undefined
  let reviews = 0
  for (const t of visibleThreads(latest, peers)) {
    const item = open.get(t)
    if (!item || (deferred && sameTask(t, deferred))) continue
    const peer = t.origin && paired(t.origin)
    if (t.origin && !peer?.online) continue
    const question = pendingQuestion(item)
    const approval = item.approval
    if (peer && npmReview(approval)) continue
    // permission.review is what this device grants the peer. For a
    // received task, only the actual approval carried by the snapshot counts.
    const id = question?.id ?? approval?.id
    if (
      !id ||
      (!question && (approval?.runId !== item.id || (peer && (!approval.name || localOnly(approval.name)))))
    )
      continue
    const key = (question ? 'answer/' : 'decision/') + item.id + '/' + id
    if (
      peer &&
      reports.some(
        (r) =>
          waitingFor(r, key) ||
          waitingFor(r, 'stop/' + item.id) ||
          (r.key === key && r.stage === 'confirmed' && paired(r.peer)),
      )
    )
      continue
    reviews++
    const at = question?.at || approval?.at || t.updated
    if (
      !first ||
      Number(!!t.pinned) > Number(!!first.pinned) ||
      (!!t.pinned === !!first.pinned && at > first.at)
    ) {
      first = {
        kind: question ? 'question' : 'review',
        thread: t.id,
        created: t.created,
        entry: item.id,
        key,
        at,
        pinned: t.pinned,
        route: peer && peerKey(peer),
        from: peer?.platform,
        channel: peer?.channel,
      }
    }
  }
  const count = reviews + handoffs + calendars
  if (!count && !notice && drafts?.length) first = draftFor(current, drafts)
  if (first?.thread) omit.add(first.thread)
  return { first, count, reviews, handoffs, calendars, omit }
}

export function sameAction(a: Action, b?: Action) {
  return (
    !!b &&
    a.kind === b.kind &&
    a.thread === b.thread &&
    a.created === b.created &&
    a.key === b.key &&
    a.route === b.route &&
    a.at === b.at
  )
}
