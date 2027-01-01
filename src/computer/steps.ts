import type { Call, StepMap } from './contracts'
import { currentGrant, useComputer } from './session'

// This side table exists only for the live local approval. The trace, approval
// detail, model response and sync payload never carry the map or the grant.
type Live = Call & { owner: string; thread: string; grant: string; map: StepMap }
let pending: Live | undefined
export function holdMap(card: Live) {
  pending = card
  const forget = () => {
    if (pending === card) pending = undefined
    unsubscribe()
  }
  const unsubscribe = useComputer.subscribe(() => {
    if (currentGrant(card.owner, card.thread) !== card.grant) forget()
  })
  return forget
}

export function currentMap(owner: string, thread: string, runId: string, callId: string) {
  const card = pending
  if (
    card &&
    card.owner === owner &&
    card.thread === thread &&
    card.runId === runId &&
    card.callId === callId &&
    currentGrant(owner, thread) === card.grant
  )
    return card.map
}
