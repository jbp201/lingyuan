/** Stored conversation entries contain only existing checkpoint references.
 * No path, preview or original file text is added to a conversation. */
export type TurnQuery = {
  projectId: string
  runId: string
  /** Successful edit_files receipts, not model-proposed filenames. */
  references: string[]
}
export type TurnMode = 'revert' | 'recover'
export type TurnSelection = {
  query: TurnQuery
  /** Checkpoints displayed in this review, newest first. */
  records: string[]
  mode: TurnMode
  paths: string[]
}
export type TurnDiff = {
  path: string
  before: string | null
  after: string
  /** Only included for an explicit local comparison with a changed file. */
  current?: string | null
  /** When normalized text hides a change in encoding or line endings. */
  formats?: { before?: string; after: string; current?: string }
}
export type TurnFile = {
  path: string
  points: string[]
  created: boolean
  returned: boolean
  /** A gap or an incomplete history makes a single combined patch misleading. */
  separate?: boolean
  canCompare?: boolean
  bytes: number
  state: 'ready' | 'returned' | 'same' | 'blocked'
  reason?: string
  diff?: TurnDiff
}
export type TurnReport = {
  projectId: string
  runId: string
  records: { id: string; title: string; at: number; pending?: boolean }[]
  files: TurnFile[]
  incomplete: boolean
}
export type TurnPlan = {
  id: string
  lease: string
  mode: TurnMode
  expires: number
  /** Historical endpoints. A revert previews after → before. */
  files: TurnDiff[]
}
export const turnLifetime = 120_000
