import type { RepositoryPath } from '../../repository/contracts'

export type ReturnCommit = { head: string; subject: string }
export type CommitPage = { offset: number; items: ReturnCommit[] }
export const returnPageSize = 40

export type WorktreeComparison = {
  id: string
  lease: string
  expires: number
  folderId: string
  primaryId: string
  primaryName: string
  branch: string
  taskHead: string
  base: string
  targetHead: string | null
  currentBranch: string | null
  start: string
  from: string
  range: 'pending' | 'separate' | 'created'
  status: 'ready' | 'blocked' | 'included' | 'empty'
  reason?: string
  count: number
  commits: CommitPage
  files: RepositoryPath[]
  skipped: number
  truncated: boolean
  taskChanges?: boolean
  keptChanges?: boolean
}
export type WorktreeMerged = {
  branch: string
  previous: string
  head: string
  count: number
  files: RepositoryPath[]
  notice?: string
}
export type TaskReview = {
  folderId: string
  prior?: { taskHead: string; targetHead: string | null; from: string }
}
