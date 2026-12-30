import type { GitSummary } from '../contracts'

export type RepositoryTab = 'changes' | 'history' | 'branches' | 'remote' | 'worktrees'
export type * from './remotes'
export type GitDistribution = 'system' | 'bundled' | 'missing'
export type RepositoryBranch = {
  name: string
  head: string
  active: boolean
  occupied?: boolean
  upstream?: string
}
export type RepositoryOverview = GitSummary & {
  worktree?: { primaryName: string; primaryId: string }
  runtime: GitDistribution
  initialized: boolean
  head: string | null
  detached: boolean
  upstream?: string
  branches: RepositoryBranch[]
  branchesTruncated: boolean
}
export type CommitRow = {
  head: string
  short: string
  parents: string[]
  author: string
  subject: string
  at: number
}
/** Both page handles are native, lease-scoped tokens, not revision expressions. */
export type RepositoryHistory = { id: string; commits: CommitRow[]; cursor?: string }
export type RepositoryPath = { path: string; status: 'A' | 'M' | 'D' }
export type RepositoryCommit = CommitRow & {
  body: string
  files: RepositoryPath[]
  skipped: number
  truncated: boolean
}
export type RepositoryIntent =
  | { kind: 'init'; branch: string }
  | { kind: 'create'; branch: string; checkout: boolean }
  | { kind: 'switch'; branch: string }

export type RepositoryPlan = {
  id: string
  lease: string
  kind: RepositoryIntent['kind']
  branch: string
  head: string | null
  target: string
  targetHead: string | null
  checkout: boolean
  files: RepositoryPath[]
  carried: number
  expires: number
}
export type RepositoryReceipt = {
  kind: RepositoryIntent['kind']
  branch: string
  head: string | null
  target: string
  checkout: boolean
  files: RepositoryPath[]
  notice?: string
}
