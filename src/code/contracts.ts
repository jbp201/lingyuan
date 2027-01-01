import type { TurnPlan, TurnQuery, TurnReport, TurnSelection } from './turns/contracts'
import type { RestoreBlock } from './timeline'
import type { WorktreeIntent, WorktreePlan, WorktreeList, WorktreeReceipt } from './worktrees/contracts'
import type { WorktreeComparison, WorktreeMerged, CommitPage } from './worktrees/return/types'
export type * from './worktrees/contracts'
import type {
  ClonePlan,
  CloneReceipt,
  RemoteIntent,
  RemoteOverview,
  RemotePlan,
  RemoteReceipt,
  RepositoryCommit,
  RepositoryHistory,
  RepositoryIntent,
  RepositoryOverview,
  RepositoryPlan,
  RepositoryReceipt,
} from './repository/contracts'
export type * from './repository/contracts'

/** Wire contract shared by Electron's trusted renderer and its project service.
 * Each selected root gets a fresh, non-persistent lease. All paths below are relative. */
export type ProjectKind = 'desktop' | 'sandbox'
export interface WorkspaceProject {
  id: string
  lease: string
  name: string
  kind: ProjectKind
  location?: string
  /** A vault failure still permits the directory the user just chose, for this session only. */
  sessionOnly?: boolean
}
/** A local bookmark carries no live lease. Only the native process resolves its id. */
export interface DesktopFolder {
  id: string
  name: string
  location: string
  updated: number
}
export interface WorkspaceContext {
  open: boolean
  projectId: string | null
  projectName: string
  kind: ProjectKind | null
  currentFile: string | null
  selection: string
  dirty: boolean
}
export interface ProjectFile {
  path: string
  size: number
  modified: number
}
export type ProjectResult = { version: string; size: number; bytes?: Uint8Array }
export interface SourceFile {
  path: string
  text: string
}
/** Editor positions are one-based, with an inclusive start and exclusive end. */
export interface CodeSelection extends SourceFile {
  fromLine: number
  fromColumn: number
  toLine: number
  toColumn: number
  dirty: boolean
}
export interface FileSnapshot extends SourceFile, ProjectFile {
  version: string
  eol: 'lf' | 'crlf'
  bom: boolean
}
export interface FileChange extends SourceFile {
  /** Null authorizes creation only. A different or missing version never overwrites a file. */
  previous: string | null
}
export interface FilePatch extends FileChange {
  before: string | null
}
export interface ChangePlan {
  id: string
  lease: string
  title: string
  runId?: string
  files: FilePatch[]
}
export type WriteStats = { created: boolean; added?: number; removed?: number }
export interface Checkpoint {
  id: string
  title: string
  runId?: string
  at: number
  paths: string[]
  /** Corresponds to paths, in order. Absent on historical journals. */
  stats?: WriteStats[]
  /** The preceding retained write from this conversation turn, when known. */
  priorInRun?: string
  /** Present only when a subset of this batch has been returned. */
  undonePaths?: string[]
  undone?: number
  pending?: boolean
}
export interface WriteResult {
  checkpoint: Checkpoint
  files: FileSnapshot[]
  removed: string[]
}
export interface ProjectTree {
  files: ProjectFile[]
  /** Picker-only metadata. Never include in the agent's text file tools. */
  documents?: ProjectFile[]
  documentsTruncated?: boolean
  /** Local project browser only. Not a text listing or agent input. */
  images?: ProjectFile[]
  imagesTruncated?: boolean
  truncated: boolean
}
export interface FileHit {
  path: string
  line: number
  column: number
  snippet: string
  offset?: number
  length?: number
}
export type GitLayer = 'working' | 'staged' | 'untracked'
export type GitFile = { path: string; index: string; work: string }
export type GitSummary = {
  branch: string
  ahead: number
  behind: number
  files: GitFile[]
  skipped: number
  truncated: boolean
}
export type GitPatch = { path: string; layer: GitLayer; patch: string; deleted: boolean }
/** The short commit ID is a label only. Snapshots are selected by list and row. */
export type GitFileHistory = {
  id: string
  path: string
  versions: { short: string; at: number; title: string }[]
  truncated: boolean
}
export type GitIntent =
  | { kind: 'stage' | 'unstage'; paths: string[]; byBlock?: true }
  | { kind: 'commit' }
  | { kind: 'undoIndex'; token: string }
export type GitIdentity = { name: string; email: string }
export type GitMessage = GitIdentity & { subject: string; body: string }
export type GitReviewFile = {
  path: string
  before: string | null
  after: string | null
  from: string
  to: string
  mixed: boolean
}
export type GitPlan = {
  id: string
  lease: string
  kind: GitIntent['kind']
  branch: string
  head: string | null
  expires: number
  files: GitReviewFile[]
  blocks?: RestoreBlock[]
  identity?: GitIdentity
}
export type GitReceipt = {
  selectedBlocks?: number
  kind: GitIntent['kind']
  branch: string
  head: string | null
  count: number
  undoIndex?: string
  undoExpires?: number
  notice?: string
}
export type BackupView = {
  path: string
  before: string | null
  text: string
  exact: boolean
  current: boolean
}
export interface FindOptions {
  query: string
  path?: string
  include?: string
  matchCase?: boolean
  whole?: boolean
  /** Opaque position returned by this same project's previous saved-text search. */
  cursor?: string
  outputChars?: number
  /** Local IPC metadata only, never part of the model's search response. */
  captureVersions?: boolean
  limit?: number
}
export interface FindResult {
  hits: FileHit[]
  truncated: boolean
  scanned: number
  /** A budget boundary can yield a next page even if this page has no hits. */
  next?: string
  limitedBy?: 'hits' | 'output' | 'bytes' | 'files'
  treeTruncated?: boolean
  unreadable?: number
  oversized?: number
  notice?: string
  /** In first-appearance order of paths in the returned page. */
  localVersions?: string[]
}
export interface WorkspaceCommand {
  program: 'git' | 'npm' | 'node'
  args: string[]
  /** Set by the saved-task picker or the original device's project assistant. */
  expectedPackage?: string
}
export interface CommandPlan {
  id: string
  lease: string
  command: WorkspaceCommand
  preview: string
  runId?: string
  task?: import('./project-tasks/catalog').TaskStamp
  /** Exact directory already displayed in preview. Never included in a task's model result or history. */
  taskRoot?: string
}
export interface WorkspaceOutput {
  requestId: string
  lease: string
  runId?: string
  channel: 'stdout' | 'stderr'
  text: string
}
export interface CommandResult {
  requestId: string
  status: 'finished' | 'failed' | 'cancelled' | 'timeout'
  exitCode: number | null
  output: string
  truncated: boolean
  durationMs: number
}
type Bound = { lease: string }
interface Calls {
  choose: [{ scope?: string; expectedId?: string; dropTicket?: string }, WorkspaceProject | null]
  clonePrepare: [{ scope: string; url: string }, ClonePlan | null]
  cloneApply: [{ scope: string; id: string }, CloneReceipt]
  cloneCancel: [{ scope: string; id: string }, void]
  recentFolders: [{ scope: string }, DesktopFolder[]]
  reopenFolder: [{ scope: string; id: string; worktreeFrom?: string }, WorkspaceProject]
  forgetFolder: [{ scope: string; id: string }, void]
  checkFolder: [Bound, void]
  saveDelivery: [Bound & { name: string; bytes: Uint8Array }, { name: string; receipt?: string } | null]
  close: [Bound, void]
  tree: [Bound, ProjectTree]
  read: [Bound & { path: string }, FileSnapshot]
  projectResult: [Bound & { path: string; version?: string }, ProjectResult]
  readDocument: [Bound & { path: string; verify?: string }, { version: string; bytes?: Uint8Array }]
  readImage: [Bound & { path: string; verify?: string }, import('../project-images/paths').ImageSnapshot]
  search: [Bound & FindOptions, FindResult]
  prepare: [Bound & { title: string; files: FileChange[]; runId?: string }, ChangePlan]
  apply: [Bound & { planId: string; paths?: string[] }, WriteResult]
  discard: [Bound & { planId: string }, void]
  history: [Bound, Checkpoint[]]
  backup: [Bound & { id: string; path: string }, BackupView]
  turnHistory: [Bound & { query: TurnQuery; focus?: string; compare?: boolean }, TurnReport]
  turnPreview: [Bound & { selection: TurnSelection }, TurnPlan]
  turnCommit: [Bound & { planId: string }, WriteResult]
  gitStatus: [Bound, GitSummary]
  repositoryHead: [Bound, string | null]
  repositoryOverview: [Bound, RepositoryOverview]
  repositoryWorktrees: [Bound, WorktreeList]
  worktreePrepare: [Bound & { intent: WorktreeIntent }, WorktreePlan | null]
  worktreeApply: [Bound & { id: string }, WorktreeReceipt]
  worktreeCompare: [Bound & { folderId: string; drafts: string[] }, WorktreeComparison]
  worktreeCommits: [Bound & { id: string; offset: number }, CommitPage]
  worktreeDifference: [Bound & { id: string; path: string }, string]
  worktreeMerge: [Bound & { id: string }, WorktreeMerged]
  repositoryHistory: [Bound & { cursor?: string }, RepositoryHistory]
  repositoryCommit: [Bound & { id: string; index: number }, RepositoryCommit]
  repositoryPatch: [Bound & { id: string; index: number; path: string }, string]
  repositoryPrepare: [Bound & { intent: RepositoryIntent }, RepositoryPlan]
  repositoryTransition: [Bound & { id: string; path: string }, string]
  repositoryApply: [Bound & { id: string }, RepositoryReceipt]
  repositoryRemotes: [Bound, RemoteOverview]
  remotePrepare: [Bound & { intent: RemoteIntent }, RemotePlan]
  remoteTransition: [Bound & { id: string; path: string }, string]
  remoteApply: [Bound & { id: string }, RemoteReceipt]
  remoteStop: [Bound & { id: string }, void]
  gitPatch: [Bound & { path: string; layer: GitLayer }, GitPatch]
  gitFileHistory: [Bound & { path: string }, GitFileHistory]
  gitFileSnapshot: [Bound & { path: string; id: string; index: number }, SourceFile]
  gitPrepare: [Bound & { intent: GitIntent }, GitPlan]
  gitApply: [Bound & { id: string; message?: GitMessage; blocks?: number[] }, GitReceipt]
  undo: [Bound & { id: string; reviewed?: string[] }, WriteResult]
  prepareCommand: [Bound & { command: WorkspaceCommand; runId?: string }, CommandPlan]
  run: [Bound & { planId: string; requestId: string }, CommandResult]
  stop: [Bound & { requestId: string }, void]
}

export type WorkspaceAction = {
  [K in keyof Calls]: { type: K } & Calls[K][0]
}[keyof Calls]

export type WorkspaceReply<A extends WorkspaceAction> = Calls[A['type']][1]

export type Dispatch = <A extends WorkspaceAction>(action: A) => Promise<WorkspaceReply<A>>
export interface WorkspacePort {
  dispatch: Dispatch
  dispose(): void
}
