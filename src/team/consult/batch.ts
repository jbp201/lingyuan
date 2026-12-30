import { create } from 'zustand'
import { scope, threadById } from '../../core/app'
import type { TeamRecord } from '../contracts'
import type { Desk } from '../session'
import type { Proposal } from '../plans'
import type { ConsultLink } from './contract'

type Stream = { owner: string; thread: string; desk: Desk; progress: TeamRecord }
export const useBatch = create<ReadonlyMap<string, Stream>>(() => new Map())

// The only chat data passed to members comes from their reviewed Proposal.
// A cancelled parent leaves its local record available by its original IDs.
export async function runBatch(
  desk: Desk,
  plan: Proposal,
  thread: string,
  run: string,
  signal: AbortSignal,
  publish: (value: ConsultLink) => void,
) {
  const owner = scope()
  const active = () =>
    owner === scope() &&
    !signal.aborted &&
    threadById(thread)?.entries.some((m) => m.id === run && m.state === 'running')
  signal.throwIfAborted()
  if (!active() || owner !== desk.owner || useBatch.getState().has(run)) throw Error('对话状态已改变。')
  let completed = -1
  try {
    return await desk.consult(plan, signal, (progress) => {
      if (!active()) return
      const n = progress.calls.filter((c) => c.state === 'done').length
      useBatch.setState(new Map(useBatch.getState()).set(run, { owner, thread, desk, progress }), true)
      if (n !== completed) {
        completed = n
        publish({
          thread,
          turn: run,
          team: progress.id,
          members: progress.calls.map((c) => ({ id: c.id, role: c.role })),
          completed,
        })
      }
    })
  } finally {
    const map = useBatch.getState()
    if (map.get(run)?.desk === desk) {
      const after = new Map(map)
      after.delete(run)
      useBatch.setState(after, true)
    }
  }
}
export type DirectConsult = {
  owner: string
  question: string
  run: (
    thread: string,
    run: string,
    signal: AbortSignal,
    link: (value: ConsultLink) => void,
  ) => Promise<TeamRecord>
}
