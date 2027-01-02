import type { AuditEntry, ApprovalRequest, Mode, Round, Route, Thinking, Usage, WebMode } from '../engine'
import type { WebSource } from '../engine'
import type { StudioKind, StudioRequest } from '../studio/contract'
import type { CreativeRequest } from '../creative/scene'
import type { PythonRequest } from '../python/contracts'
import type { BoardRequest } from '../board/contracts'
import type { ScanRequest } from '../scan/contract'
import type { TeamRequest } from '../team/contracts'
import type { PlannerRequest } from '../planner/contracts'
import type { AnalysisTable } from '../python/agent/contracts'
import type { OrganizeRequest } from '../organize/contracts'
import type { AssembleRequest } from '../assemble/contract'
import type { KnowledgeHit } from '../knowledge/contract'
import type { BilingualRequest } from '../bilingual/contract'
import type { TaskQuestion } from './questions'
import type { PlanLink, WorkPlan } from '../plans/state'
import type { SharedPlan } from '../plans/transfer'
import type { WritingTarget, WritingResult } from '../writing/contracts'
import type { Pattern } from '../guides/forms/model'
export type PageId =
  | 'home'
  | 'thread'
  | 'tasks'
  | 'planner'
  | 'spaces'
  | 'studio'
  | 'library'
  | 'knowledge'
  | 'code'
  | 'skills'
  | 'workflow'
  | 'tools'
  | 'link'
  | 'models'
  | 'usage'
  | 'settings'
  | 'creative'
  | 'python'
  | 'board'
  | 'scan'
  | 'listen'
  | 'study'
  | 'team'
  | 'transfer'
  | 'vault'
  | 'chatImport'
  | 'samples'
  | 'organize'
  | 'assemble'
  | 'bilingual'
export type FileAccess = 'read' | 'ask' | 'write'
export type Theme = 'system' | 'dark' | 'light'
export type HomeMode = 'daily' | 'research' | 'office' | 'campus' | 'coding' | 'design'
export type Layout = {
  preset: HomeMode
  quick: string[]
  side: PageId[]
  tabs: PageId[]
  showAgenda: boolean
  showRecent: boolean
}
export type Project = {
  exercise?: import('../lessons/model').Exercise
  id: string
  /** Default for conversations in this project, local to this account and device. */
  chatBinding?: string
  preset?: 'thesis' | 'office' | 'delivery'
  starred?: boolean
  searchNotes?: boolean
  /** Local library keys. Links never grant permission to send a document to a model. */
  linked?: string[]
  pinnedSources?: string[]
  hiddenResults?: string[]
  title: string
  goal: string
  color: string
  due?: string
  updated: number
  created: number
  done?: boolean
}
export type NoteSnapshot = {
  title: string
  content: string
  tags: string[]
  project?: string
  at: number
}
export type Note = {
  id: string
  title: string
  content: string
  created: number
  updated: number
  project?: string
  source?: string
  tags: string[]
  pinned?: boolean
  removed?: number
  history?: NoteSnapshot[]
}
export type Attachment = {
  /** Explicit per-attachment permission to read text segments in this local turn. */
  onDemand?: true
  sourceVersion?: import('../delivery/source-review').SourceSelection
  analysis?: AnalysisTable
  evidence?: KnowledgeHit
  /** Text can be provided with later follow-up questions unless explicitly turned off. */
  reuse?: boolean
  excerpt?: boolean
  work?: {
    owner: string
    kind: 'document' | 'sheet' | 'slides'
    revision: number
    /** A picked version for a same-thread follow-up. Keep unrelated tools out of this turn. */
    focused?: boolean
    includeNotes?: boolean
    selection?: import('../office/selection').WorkSelection
  }
  id: string
  name: string
  size: number
  text?: string
  image?: string
  kind?: 'note' | 'file' | 'studio' | 'image'
  source?: string
}
export type Artifact = {
  /** A value-only workbook created from this reply's numbered table. */
  fromReplyTable?: number | 'all'
  id: string
  kind: StudioKind
  title: string
  pageCount?: number
  warnings?: string[]
}
export type SharedResult = Artifact | { id: string; kind: 'study'; title: string }
export type Approval = Omit<ApprovalRequest, 'args'> & { at: number }
export type WorkState = 'running' | 'review' | 'done' | 'stopped' | 'failed' | 'queued'
export type ComposerMode = Mode | 'auto'
export type ChatEntry = {
  id: string
  /** Local pointers to the originating team. No member output in chat snapshots. */
  /** A local, user-confirmed deliverable and the final receipt for this run. */
  goal?: import('../delivery-goal/model').Goal
  /** The saved level belongs to this one turn, not to the conversation. */
  effortOnce?: true
  /** Skip incoming conversation history and omit this exchange from automatic follow-ups. */
  freshTurn?: true
  aim?: import('../delivery-goal/model').AimState
  consultOnly?: true
  consult?: import('../team/consult/contract').ConsultLink
  /** Local source positions for the per-round context counts. No message text. */
  contextSources?: import('../conversation-context/policy').ContextSources
  /** A copied device message must not become eligible for local auto-extraction. */
  contextForeign?: true
  /** Historical visible text. Imported messages never carry actions or model credentials. */
  importedFrom?: import('../conversation-import/model').Origin
  /** The local model turn was given a window grant. Never relay the observation or its approval. */
  windowTask?: boolean
  onlyReply?: import('../delivery/compatibility').ReplyKind
  deliveryOffer?: import('../delivery/compatibility').DeliveryOffer
  composerMode?: ComposerMode
  requestProtocol?: import('../engine').Protocol
  /** A local snapshot at enqueue time, independent of later edits to the saved model. */
  modelLimits?: import('./model-limits').ModelLimits
  /** The service grant is never persisted. This only prevents a silent replay. */
  usedMcp?: true
  writing?: WritingTarget
  writingResult?: WritingResult
  questions?: TaskQuestion[]
  plan?: WorkPlan
  planStep?: PlanLink
  interrupted?: boolean
  role: 'user' | 'assistant'
  text: string
  at: number
  state?: WorkState
  model?: string
  routeName?: string
  skillName?: string
  /** The public method actually selected for this local turn. No draft, file content or candidate history. */
  usedMethod?: import('../method-match/choice').Method
  bindingId?: string
  web?: WebMode
  info?: string
  error?: string
  /** Local diagnostic fields only. Paired devices get a short summary. */
  failure?: import('../engine/failures').RunFailure
  thinking?: string
  /** Actual effort sent for this turn, independent of any streamed reasoning text. */
  effort?: Thinking
  usage?: Usage
  rounds?: Round[]
  steps?: AuditEntry[]
  /** Index metadata stays with this local turn. It is never model context or shared-work data. */
  paperHits?: import('../paper-cards/model').PaperBatch[]
  /** Local version and export inspection. Never a work lookup for peer devices. */
  exportLinks?: import('../office/verification/lane').ExportLink[]
  paperChecks?: import('../paper-cards/model').AcceptedPaper[]
  duration?: number
  approval?: Approval
  attachments?: Attachment[]
  materialRefs?: { entry: string; file: string; lengths: number[] }[]
  usePriorMaterials?: boolean
  artifacts?: Artifact[]
  /** Inline file bytes are reconstructed from the UTF-8 text in this local entry. */
  outputs?: import('../delivery/files').FileSet[]
  /** Last fully decoded set of layers. A draft does not count as a delivered file. */
  drawing?: import('../delivery/drawing').DrawingDraft
  sharedWorks?: SharedResult[]
  /** Expiring offers from the original device. A received ZIP never becomes a message attachment. */
  sharedFiles?: import('../sync/files/protocol').FileOffer[]
  sharedSources?: WebSource[]
  origin?: string
  /** Local record of the device that queued this entry, never forwarded. */
  sentBy?: string
  /** Local target at enqueue time. A changed folder cannot receive a waiting request. */
  supplementFor?: string
  queueTarget?: { folder?: string; project?: string }
  canWithdraw?: boolean
  mode?: Mode
  skill?: string
}
export type SourceLink = {
  channel: 'lan' | 'account'
  device: string
  linkId?: string
  name: string
  originalId: string
}
export type Thread = {
  id: string
  /** Local navigation only. Never expose linked conversations to model or paired device. */
  localBranch?: import('../conversation-branches/model').BranchPoint
  /** Device-local history boundary. Never include in a fork, backup or paired thread. */
  localContext?: import('../conversation-context/policy').LocalContext
  /** User-entered background kept on the original device and thread. */
  brief?: import('../conversation-context/brief').ThreadBrief
  /** Local origin and revision, not a link to the external account. */
  archiveStamp?: import('../conversation-import/model').ArchiveStamp
  /** Local selection for future requests. It cannot grant access to new material. */
  historyRange?: import('../conversation-context/policy').HistoryRange
  /** Device-local opt-out or current source positions. No excerpt text. */
  goalRelay?: import('../conversation-context/goals').GoalRelay
  /** The latest local interruption reminder hidden by this device's user. */
  recoveryDismissed?: string
  queueHold?: import('./prompt-queue').QueueHold
  composerMode?: ComposerMode
  effort?: Thinking
  /** Existing local works opened alongside this thread; never sent to paired devices. */
  openPapers?: string[]
  writingDesk?: string
  chatBinding?: string
  activity?: { id: string; at: number; read: boolean; manual?: true }
  usePriorMaterials?: boolean
  knowledgeIds?: string[]
  workspace?: { id: string; name: string; access?: FileAccess }
  title: string
  created: number
  updated: number
  project?: string
  entries: ChatEntry[]
  pinned?: boolean
  archived?: boolean
  skill?: string
  mode?: Mode
  private?: boolean
  origin?: SourceLink
  originAt?: number
  historyGaps?: string[]
  historyEnabled?: boolean
  historyWait?: { before: string; nonce: string; at: number }
  originNode?: string
  /** Paired project label, scoped to the exact channel and link in origin. */
  remoteSpace?: string
  remoteSpaceAt?: number
  sharedPlan?: SharedPlan
  localAlias?: string
  sourceUnavailable?: boolean
  /** The original device needs a fresh share on this particular pairing. */
  needsShare?: boolean
}
export type ModelSet = {
  id: string
  name: string
  bindingId: string
  skill?: string
  effort: Thinking
  mode: ComposerMode
}
export type Binding = {
  id: string
  name: string
  route: Route
  created: number
  limits?: import('./model-limits').ModelLimits
}
export type Skill = {
  id: string
  name: string
  group: string
  description: string
  system: string
  examples: string[]
  icon: string
  accent: string
  source?: 'local' | 'catalog'
  version?: number
}
export type WorkflowStep = { id: string; role: string; title: string; task: string; binding?: string }
export type Flow = { id: string; title: string; description: string; steps: WorkflowStep[] }
export type FlowProgress = {
  executed?: { step: number; model: string; label: string }[]
  id: string
  flow: Flow
  input: string
  outputs: string[]
  created: number
  updated: number
  project?: string
}
export type Data = {
  layout?: Layout
  imports: string[]
  threads: Thread[]
  notes: Note[]
  noteTrash: Note[]
  projects: Project[]
  favorites: string[]
  skills: Skill[]
  activeBinding: string
  bindings: Binding[]
  modelSets?: ModelSet[]
  teamRecipes?: import('../team/consult/recipes').TeamRecipe[]
  flows: Flow[]
  taskForms: Pattern[]
  homePins?: string[]
  planTemplates?: (WorkPlan & { id: string })[]
  workflowRuns: FlowProgress[]
  defaultFileAccess?: FileAccess
  defaultMode: ComposerMode
  modePreferenceVersion?: 1
  thinking: Thinking
  instructions: string
  budget: number
  budgetPeriod: 'day' | 'month'
  notify: boolean
  keepTray: boolean
  privateByDefault?: boolean
  autoLan: boolean
  sync: boolean
  syncConversations: boolean
  syncHistory: boolean
  memories: string[]
  autoTitle: boolean
}
export type MessageField = 'all' | 'text' | 'action' | 'model' | 'thought'
export type SearchTarget =
  { entry: string; type: 'step'; index: number; step: string } | { entry: string; type: 'thought' }
export type UiState = {
  page: PageId
  nextWorkspace?: Thread['workspace']
  effort?: Thinking
  nextBinding?: string
  knowledgeIds?: string[]
  thread?: string
  project?: string
  projectTab?: 'overview' | 'tasks' | 'schedule' | 'files'
  remoteSpaceKey?: string
  sidebar: boolean
  compact: boolean
  search: boolean
  searchWithin?: string
  focusEntry?: string
  searchTarget?: SearchTarget
  /** Identifiers for the results on this page. Never part of a saved Thread. */
  searchTrail?: {
    thread: string
    query: string
    field: MessageField
    cursor: number
    items: { entry: string; target?: SearchTarget }[]
  }
  activeDialog?:
    | 'login'
    | 'api'
    | 'mcp'
    | 'route'
    | 'account'
    | 'skill'
    | 'attach'
    | 'help'
    | 'manual'
    | 'layout'
    | 'appearance'
    | 'intro'
    | 'outputs'
    | 'pdfPlans'
    | 'pdfFromDraft'
  draft: string
  /** In-memory only. Distinguish an explicitly replaced draft even when its text is identical. */
  draftRevision?: number
  localOnly?: boolean
  web?: WebMode
  skillId?: string
  mode: ComposerMode
  attachments: Attachment[]
  studioRequest?: StudioRequest
  creativeRequest?: CreativeRequest
  pythonRequest?: PythonRequest
  boardRequest?: BoardRequest
  scanRequest?: ScanRequest
  listenRequest?: { id: string; file?: File; record?: string; cue?: string }
  studyRequest?: import('../study/types').Request
  teamRequest?: TeamRequest
  plannerRequest?: PlannerRequest
  organizeRequest?: OrganizeRequest
  assembleRequest?: AssembleRequest
  bilingualRequest?: BilingualRequest
  archive?: File
  delivery?: { id: string; title: string; keys: string[]; from: string }
  vaultFile?: File
  noteId?: string
  newNoteRequest?: string
  focusSkill?: string
  focusForm?: string
  flowDraft?: Flow
  currentTool?: string
  compareRequest?: { id: string; files: [File, File] }
  notice?: { id: number; text: string; type: 'alert' | 'ok' }
}
