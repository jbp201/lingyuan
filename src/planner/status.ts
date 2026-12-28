import { create } from 'zustand'

export interface PlannerStatus {
  today: number
  overdue: number
}
export const usePlannerStatus = create<PlannerStatus>(() => ({ today: 0, overdue: 0 }))
