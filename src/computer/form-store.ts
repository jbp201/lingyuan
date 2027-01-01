import { create } from 'zustand'
import {
  finishMarks,
  marks,
  stopReasons,
  type FormStop,
  type FormPreview,
  type Mark,
  type Progress,
} from './batch'
import type { Call } from './contracts'

type Review = Call & { owner: string; thread: string; grant: string; form: FormPreview }
type RecordRow = Call & {
  owner: string
  thread: string
  states: Mark[]
  targets?: string[]
  reason?: FormStop
}
let pending: Review | undefined
export const useFormRecords = create<{ rows: RecordRow[] }>(() => ({ rows: [] }))

// Only a current local approval may bind a progress event. The progress
// channel carries no user text. Drop even the approved headings on revoke.
export function receiveForm(grant: string, progress: Progress) {
  const card = pending
  if (
    !card ||
    card.grant !== grant ||
    card.runId !== progress.runId ||
    card.callId !== progress.callId ||
    card.form.nonce !== progress.nonce ||
    !Array.isArray(progress.marks) ||
    progress.marks.length !== card.form.rows.length ||
    progress.marks.some((m) => !Object.hasOwn(marks, m))
  )
    return
  const row: RecordRow = {
    thread: card.thread,
    owner: card.owner,
    callId: card.callId,
    runId: card.runId,
    states: [...progress.marks],
    reason: progress.reason && Object.hasOwn(stopReasons, progress.reason) ? progress.reason : undefined,
    targets: card.form.rows.map((item) => item.target),
  }
  useFormRecords.setState((s) => ({
    rows: [row, ...s.rows.filter((item) => item.runId !== row.runId || item.callId !== row.callId)].slice(
      0,
      16,
    ),
  }))
}

export function endForm(revoke = false) {
  const card = pending
  pending = undefined
  if (!card && !revoke) return
  useFormRecords.setState((s) => ({
    rows: s.rows.map((row) => {
      const same = row.runId === card?.runId && row.callId === card.callId
      if (!same && !revoke) return row
      return {
        ...row,
        states: same ? finishMarks(row.states) : row.states,
        reason:
          same && !row.reason && row.states.some((m) => m === 'waiting' || m === 'working')
            ? 'stopped'
            : row.reason,
        targets: revoke ? undefined : row.targets,
      }
    }),
  }))
}

export function holdForm(card: Review) {
  endForm()
  pending = card
  return () => {
    if (pending === card) endForm()
  }
}
export function currentForm(owner: string, thread: string, grant: string | undefined, request: Call) {
  const card = pending
  return card?.owner === owner &&
    card.thread === thread &&
    card.grant === grant &&
    card.runId === request.runId &&
    card.callId === request.callId
    ? card.form
    : undefined
}
if (typeof window !== 'undefined')
  for (const key of ['lingyuan:scope-leave', 'lingyuan:sign-out', 'pagehide']) {
    window.addEventListener(key, () => {
      pending = undefined
      useFormRecords.setState({ rows: [] })
    })
  }
