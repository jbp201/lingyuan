import { data, threadById, useStoreStatus } from '../core/app'
import { hasQueue } from '../core/prompt-queue'
import type { Artifact, ChatEntry, Thread } from '../core/types'
import type { AuditEntry, OfficeFinish } from '../engine/contracts'
import { progressName, progressRecord } from '../task-progress/model'
import { validGoal } from './model'
import { officePaused, officeProgress } from './office'

function ownOffice(thread: Thread, user: ChatEntry) {
  const goal = user.goal
  if (
    !goal ||
    !validGoal(goal) ||
    goal.target === 'files' ||
    goal.target === 'project' ||
    thread.origin ||
    thread.sourceUnavailable ||
    thread.workspace ||
    thread.project ||
    user.mode !== 'execute' ||
    (user.composerMode !== 'execute' && user.composerMode !== 'auto') ||
    user.origin ||
    user.sentBy ||
    user.contextForeign ||
    user.importedFrom ||
    user.interrupted ||
    user.windowTask ||
    user.writing ||
    user.planStep ||
    user.onlyReply ||
    user.consultOnly ||
    (user.web && user.web !== 'off') ||
    user.attachments?.some((a) => a.analysis || a.work || a.sourceVersion)
  )
    return
  return goal.office?.slice() ?? [goal.target]
}

// PDFs have no Office inspection ticket. Pin the exact local attachment at
// generation, without retaining a second copy, reading unrelated works or
// publishing a hash. The original generator already checks the page count.
async function pdfProof(owner: string, item: Artifact, current: () => boolean) {
  const { loadAttachment, loadWork, studioRevision, openEditor } = await import('../studio/library')
  const { digest } = await import('../transfer/shared')
  if (!current() || !item.pageCount || !Number.isSafeInteger(item.pageCount) || item.pageCount < 1) return
  const version = await studioRevision(item.id, owner)
  if (
    !current() ||
    version?.kind !== 'pdf' ||
    version.revision !== 1 ||
    version.updatedAt !== version.createdAt
  )
    return
  const work = await loadWork(item.id, owner)
  if (
    !current() ||
    work.id !== item.id ||
    work.kind !== 'pdf' ||
    work.content.kind !== 'pdf' ||
    work.title !== item.title ||
    work.revision !== 1 ||
    work.createdAt !== version.createdAt ||
    work.updatedAt !== version.updatedAt
  )
    return
  const bytes = await loadAttachment(item.id, owner)
  if (!current() || bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') return
  const hash = await digest(bytes)
  const draft = openEditor(item.id, owner)?.read()
  if (!current() || (draft && (draft.status !== 'ready' || draft.work.revision !== 1))) return
  return { hash, created: version.createdAt }
}

function sameStep(a: AuditEntry, b?: AuditEntry) {
  return (
    !!b &&
    a.id === b.id &&
    a.name === b.name &&
    a.status === b.status &&
    a.round === b.round &&
    a.risk === b.risk &&
    a.decision === b.decision &&
    a.reference === b.reference &&
    a.args?.kind === b.args?.kind
  )
}

/** Lives only for this task. There is no wire field or stored permission
 * to opt in a copied answer, another turn or an ordinary conversation. */
export function officeFinish(
  thread: Thread,
  user: ChatEntry,
  owner: string,
  run: string,
  active: () => boolean,
  remaining: () => readonly string[] | undefined,
): (OfficeFinish & { remember: (item: Artifact) => void }) | undefined {
  const selected = ownOffice(thread, user)
  const goal = user.goal
  if (!selected || !goal) return
  const session = useStoreStatus.getState()
  const chosen = thread.chatBinding ?? data().activeBinding
  const goalText = JSON.stringify(goal)
  const saved = new Map<string, Artifact>()
  let pdf: ReturnType<typeof pdfProof> | undefined
  let finalReview = false
  const current = () =>
    session.ready && session.scope === owner && session === useStoreStatus.getState() && active()
  function live() {
    if (!current()) return
    const t = threadById(thread.id)
    if (
      !t ||
      t.created !== thread.created ||
      hasQueue(t) ||
      (t.chatBinding ?? data().activeBinding) !== chosen
    )
      return
    const row = t.entries.at(-1),
      request = t.entries.at(-2)
    if (
      !request ||
      request.id !== user.id ||
      request.role !== 'user' ||
      request.goal !== goal ||
      request.text !== user.text ||
      request.bindingId !== user.bindingId ||
      !ownOffice(t, request) ||
      JSON.stringify(goal) !== goalText ||
      !row ||
      row.id !== run ||
      row.role !== 'assistant' ||
      row.aim?.spec !== goal ||
      row.state !== 'running' ||
      row.windowTask ||
      row.planStep ||
      row.consultOnly ||
      row.outputs?.length ||
      row.drawing ||
      officePaused(row)
    )
      return
    return row
  }

  return {
    run,
    limit: goal.limit,
    selected,
    remember(item) {
      saved.set(item.id, { ...item })
      if (item.kind === 'pdf' && selected.includes('pdf') && (selected.length > 1 || finalReview))
        pdf = pdfProof(owner, item, current).catch(() => undefined)
    },
    async check(steps, signal, executing) {
      const row = live()
      if (
        !row ||
        signal.aborted ||
        steps.length !== (row.steps?.length ?? 0) ||
        steps.some((s, i) => !sameStep(s, row.steps?.[i]))
      )
        return
      if (executing) {
        const last = steps.at(-1)
        if (
          last?.id !== executing ||
          last.name !== 'create_work' ||
          last.risk !== 'write' ||
          last.status !== 'running' ||
          last.decision !== 'allowed'
        )
          return
      }
      const history = executing ? steps.slice(0, -1) : steps
      for (const step of history) {
        if (step.name !== progressName) continue
        const progress = progressRecord([step])
        if (!progress?.list || progress.list.some((v) => v.status === 'blocked')) return
      }
      const ledger = officeProgress(selected, { steps: history, artifacts: row.artifacts })
      const allowed = remaining()
      if (
        ledger.conflict ||
        ledger.results.size !== saved.size ||
        ledger.results.size !== (row.artifacts?.length ?? 0) ||
        (allowed && ledger.missing.some((k) => !allowed.includes(k)))
      )
        return
      finalReview = true
      if (!ledger.results.size) return ledger.missing

      const { changeEvent, openEditor } = await import('../studio/library')
      let modified = false
      function changed(event: Event) {
        const item = (event as CustomEvent<{ scope: string; id: string }>).detail
        if (item?.scope === owner && saved.has(item.id)) modified = true
      }
      window.addEventListener(changeEvent, changed)
      try {
        for (const [kind, item] of ledger.results) {
          const original = saved.get(item.id)
          const step = history.find((s) => s.name === 'create_work' && s.reference === 'studio:' + item.id)
          if (
            !current() ||
            signal.aborted ||
            modified ||
            !step?.endedAt ||
            !step.decisionAt ||
            original?.kind !== kind ||
            item.title !== original.title ||
            item.pageCount !== original.pageCount
          )
            return
          let created: number
          if (kind === 'pdf') {
            const first = await pdf
            if (!first) return
            const now = await pdfProof(owner, item, current)
            if (!now || first.hash !== now.hash || first.created !== now.created) return
            created = first.created
          } else {
            const links = row.exportLinks?.filter((l) => l.version.id === item.id)
            if (
              links?.length !== 1 ||
              links[0].version.kind !== kind ||
              links[0].report?.status === 'blocked'
            )
              return
            const { checkOfficeLocation } = await import('../office/check')
            await checkOfficeLocation(owner, links[0].version, undefined, signal)
            created = links[0].version.createdAt
          }
          if (created < Math.max(row.at, step.startedAt, step.decisionAt) || created > step.endedAt) return
        }
        // A delayed streaming flush can replace the row without changing
        // any receipt. Compare the evidence rather than its object identity.
        const latest = live()
        if (
          signal.aborted ||
          modified ||
          !latest ||
          latest.steps?.length !== steps.length ||
          steps.some((s, i) => !sameStep(s, latest.steps?.[i])) ||
          latest.artifacts?.length !== saved.size ||
          latest.artifacts.some((item) => saved.get(item.id)?.kind !== item.kind) ||
          latest.exportLinks !== row.exportLinks
        )
          return
        for (const item of saved.values()) {
          const draft = openEditor(item.id, owner)?.read()
          if (draft && (draft.status !== 'ready' || draft.work.revision !== 1)) return
        }
        return ledger.missing
      } finally {
        window.removeEventListener(changeEvent, changed)
      }
    },
  }
}
