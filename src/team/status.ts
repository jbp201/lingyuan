import { create } from 'zustand'

/** Reading the shell indicator never initializes a session or starts a request. */
export interface TeamStatus {
  running: number
  sessionId?: string
}
export const useTeamStatus = create<TeamStatus>(() => ({ running: 0 }))
