import type { Attachment } from '../core/types'
import type { StudioRequest } from '../studio/contract'
import type { Thinking, Usage } from '../engine'

export type TeamPreset = 'research' | 'design' | 'delivery' | 'office' | 'bilingual'
export type TeamMode = 'roles' | 'models'
export interface TeamRequest {
  id: string
  sessionId?: string
  mode?: TeamMode
  preset?: TeamPreset
  prompt?: string
  attachments?: Attachment[]
}
export interface TeamProps {
  scope: string
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  ask: (prompt: string) => void
  openOffice: (request: Omit<StudioRequest, 'id'>) => void
  request?: TeamRequest
  onConsumed?: () => void
}

export type TeamMember = {
  id: string
  name: string
  focus: string
  effort?: Thinking
  skill: string
  binding: string
}
export type CallStatus = 'running' | 'done' | 'stopped' | 'failed'
export type WorkType = 'initial' | 'follow' | 'merge'
export type Attempt = {
  id: string
  member: string
  action: WorkType
  binding: string
  channel: string
  model: string
  role: string
  skill: string
  state: CallStatus
  effort?: Thinking
  text: string
  started: number
  ended?: number
  thinking?: boolean
  previous?: string
  retryOf?: string
  inputs?: string[]
  notes?: string[]
  instruction: string
  /** Conversation-origin initial call. instruction is only this member's task. */
  consult?: true
  includeMaterials: boolean
  error?: string
  warning?: string
  usage?: Usage
  receipt?: string
  estimate?: string
}
export type MarkKind = 'evidence' | 'dispute' | 'idea'
export type Mark = { id: string; kind: MarkKind; attempt: string; excerpt: string; note: string }
/** Local pointers only. The shared prompt is the sole stored copy of the excerpts. */
export type AnswerRef = { thread: string; question: string; answer: string }
export type ReviewSpan = { tag: string; from: number; to: number }
export type TeamRecord = {
  id: string
  answerReview?: { version: 1; target: AnswerRef; spans: ReviewSpan[] }
  updated: number
  created: number
  mode: TeamMode
  preset: TeamPreset
  prompt: string
  members: TeamMember[]
  sharedSkill: string
  thinking: Thinking
  maxTokens: number
  attachments: Attachment[]
  calls: Attempt[]
  marks: Mark[]
  delivery?: string
  drafts: Record<string, string>
}

export type TeamCard = {
  id: string
  forAnswer?: AnswerRef
  updated: number
  title: string
  mode: TeamMode
  preset: TeamPreset
  running: number
  answers: number
  hasDelivery: boolean
}
