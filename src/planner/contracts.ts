import type { ReactNode } from 'react'

export type MilestonePreset = 'thesis' | 'delivery' | 'office'
export type PlannerLinks = { project?: string; thread?: string; note?: string }
// Local navigation only. Calendar files and paired plans omit this pointer.
export type RecordingLocation = { transcript: string; cue: string }
export interface PlannerRequest extends PlannerLinks {
  id: string
  taskId?: string
  date?: string
  title?: string
  text?: string
  file?: { name: string; bytes: Uint8Array }
  preset?: MilestonePreset
  meeting?: ImportSet
  studyDeck?: string
  recording?: RecordingLocation
}
export interface PlannerProps {
  scope: string
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  shareFile?: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  request?: PlannerRequest
  onConsumed?: () => void
  openThread?: (id: string) => void
  openProject?: (id: string) => void
  openNote?: (id: string) => void
  ask?: (prompt: string) => void
  enableNotifications?: () => Promise<boolean>
  renderSharing?: (task: Task) => ReactNode
  layout?: 'auto' | 'compact' | 'full'
}
export type PlannerCompactProps = { scope: string; open: (request: PlannerRequest) => void }
export type PlannerNotice = { scope: string; taskId: string; title: string; body: string }
export type TaskState = 'todo' | 'doing' | 'done'
export type Priority = 'high' | 'normal' | 'low'
export type ChecklistRow = { id: string; title: string; done: boolean }
export type Schedule = {
  /** A date for an all-day entry, an ISO instant or floating local date-time for a timed one. */
  start?: string
  /** Exclusive, including for all-day entries. */
  end?: string
  zone?: string
}
export interface Task extends PlannerLinks, Schedule {
  id: string
  studyDeck?: string
  recording?: RecordingLocation
  title: string
  details: string
  location?: string
  state: TaskState
  priority: Priority
  milestone: boolean
  checklist: ChecklistRow[]
  remindBefore?: number
  uid?: string
  created: number
  updated: number
  completed?: number
}
export type Change = { next: Task; previous: number | null }
export type Candidate = { task: Task; warning?: string; needsReview?: boolean }
export interface ImportSet {
  rows: Candidate[]
  issues: string[]
}
export type View = 'today' | 'week' | 'month' | 'board'
