/** The platform owns TLS, streaming, native login and secure storage. All timestamps are
 * Unix seconds for station data, and Unix milliseconds in agent events and audit entries. */
export interface HttpRequest {
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  headers: Record<string, string>
  body?: string
  stream?: boolean
}

export interface HttpReply {
  status: number
  headers: Record<string, string>
  body: string | AsyncIterable<string>
  /** Raw Set-Cookie lines. Never include them in UI events. */
  cookies?: string[]
}

export type Transport = (request: HttpRequest, signal: AbortSignal) => Promise<HttpReply>
export type StationLogin = { kind: 'pat'; pat: string } | { kind: 'web'; refresh: string; sid?: string }

export type Protocol = 'chat' | 'responses' | 'anthropic'
export type Mode = 'chat' | 'plan' | 'execute'
export type Thinking = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface StationRoute {
  kind: 'station'
  tokenId: number
  group: string
  model: string
  protocol: Protocol
  accountId?: number
  sessionId?: string
}
export interface DeepSeekRoute {
  kind: 'deepseek'
  model: string
  protocol: Protocol
}
export interface CustomRoute {
  kind: 'custom'
  /** The base API URL, with or without /v1. */
  baseUrl: string
  model: string
  protocol: Protocol
  secretId: string
}
export type DirectRoute = DeepSeekRoute | CustomRoute
export type Route = StationRoute | DirectRoute

export interface Account {
  id: number
  username: string
  displayName: string
  group: string
  quota: number
  used: number
  requests: number
}

export interface Group {
  name: string
  description: string
  ratio: number | null
}

export interface Token {
  id: number
  name: string
  suffix: string
  group: string
  status: number
  expires: number
  remaining: number | null
  used: number
  models: string[] | null
  autoGroups: string[]
}

export interface NewToken {
  name: string
  group: string
  /** Null means unlimited. All quota fields are raw station units. */
  quota: number | null
  expires?: number
  models?: string[]
}

export interface Rate {
  /** USD per million tokens, prior to the account group multiplier. */
  input: number | null
  output: number | null
  cached: number | null
  cacheWrite: number | null
  perRequest: number | null
}

export interface Model extends Rate {
  name: string
  vendor: string
  groups: string[]
  protocols: Protocol[]
  endpoints: string[]
  /** Later tiers apply above this many context tokens. */
  tiers: (Rate & { above: number })[]
  dynamic: boolean
}

export interface StationSnapshot {
  profile: Account | null
  sessionId: string | null
  authKind: StationLogin['kind'] | null
  groups: Group[]
  models: Model[]
  tokens: Token[]
  quotaPerUnit: number
  currency: string
  exchangeRate: number
  maxLogDays: number
  logExportEnabled?: boolean
}

export interface Page<T> {
  rows: T[]
  page: number
  pageSize: number
  total: number
}
export interface TimeRange {
  from: number
  to: number
}
export interface UsageQuery extends Partial<TimeRange> {
  page?: number
  pageSize?: number
  type?: number
  token?: string
  model?: string
  group?: string
  requestId?: string
}
export interface LogRow {
  id: number
  quotaReported?: boolean
  at: number
  type: number
  token: string
  group: string
  model: string
  actualModel?: string
  requestId: string
  input: number
  output: number
  cached: number
  quota: number
  seconds: number
  stream: boolean
  detail: string
}
export interface UsagePage extends Page<LogRow> {
  stats: { quota: number; rpm: number; tpm: number } | null
}
export interface TrendPoint {
  at: number
  model: string
  requests: number
  tokens: number
  quota: number
}

/** Short-lived device-link credential, consumed in platform memory only. */
export interface LinkSession {
  token: string
  expires: number
  userId: number
}

export type LogoutResult = 'closed' | 'local' | 'unconfirmed'
export interface LoginDevice {
  handle: string
  current: boolean
  device: string
  method: string
  network: string
  created: number
  active: number
  expires: number
}
export interface StationClient {
  login(login: StationLogin, signal?: AbortSignal): Promise<StationSnapshot>
  logout(): Promise<LogoutResult>
  loginDevices(signal?: AbortSignal): Promise<LoginDevice[]>
  signOutDevice(handle: string, signal?: AbortSignal): Promise<void>
  linkSession(signal?: AbortSignal): Promise<LinkSession>
  snapshot(signal?: AbortSignal): Promise<StationSnapshot>
  models(group: string, signal?: AbortSignal): Promise<string[]>
  tokens(page?: number, pageSize?: number, signal?: AbortSignal): Promise<Page<Token>>
  createToken(draft: NewToken, signal?: AbortSignal): Promise<void>
  setTokenEnabled(id: number, enabled: boolean, signal?: AbortSignal): Promise<void>
  usage(query?: UsageQuery, signal?: AbortSignal): Promise<UsagePage>
  exportUsage(query: UsageQuery, signal: AbortSignal, progress?: (count: number) => void): Promise<LogRow[]>
  spent(range: TimeRange, signal?: AbortSignal): Promise<number>
  trend(range: TimeRange, signal?: AbortSignal): Promise<TrendPoint[]>
}

export interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string
  /** User-supplied inline image data URLs, no file paths or remote fetches. */
  images?: string[]
  /** Optional prior provider reasoning for compatible tool-enabled sessions. */
  reasoning?: string
}
export interface Material {
  id: string
  name: string
  text: string
  /** An explicit prefix limit. The unabridged source remains local. */
  lead?: number
}

export type ToolRisk = 'read' | 'write' | 'command' | 'external'
export type ToolArgs = Record<string, unknown>
export interface ToolCall {
  id: string
  name: string
  args: ToolArgs
}
export interface ToolContext {
  signal: AbortSignal
  runId: string
  mode: Mode
  round: number
  callId: string
  /** Remaining characters available in this call's model feedback. */
  outputChars?: number
  /** Opaque platform plan returned by prepare. Never sent to the model. */
  prepared?: unknown
  /** Only for the approved edit_files execute phase. Retain the confirmed
   * checkpoint if an optional post-write check is subsequently interrupted. */
  written?: (receipt: { text: string; reference: string }) => void
}
export interface ToolPreview {
  summary: string
  detail?: string
  /** A read-only operation can also require consent to disclose local results. */
  confirmRead?: boolean
  prepared?: unknown
  /** Release an unused preview ticket after a denial, cancellation or completion. */
  dispose?: () => void | Promise<void>
}
/** A device-only snapshot of the project's saved versions taken after
 * one approved npm process. No file names, source text or live leases. */
export interface TaskFiles {
  project: string
  binding: string
  versions: (string | null)[]
}
export interface ToolResult {
  text: string
  ok?: boolean
  /** Only a confirmed read_image can supply a one-time image result. */
  image?: string
  /** Local reference for the platform to offer navigation or undo. */
  reference?: string
  taskFiles?: TaskFiles
}
export interface Tool {
  name: string
  description: string
  parameters: Record<string, unknown>
  risk: ToolRisk
  /** Pure, local conflict key. Opt-in for non-interactive reads only. */
  readKey?: (args: ToolArgs) => string
  prepare?(args: ToolArgs, context: ToolContext): Promise<ToolPreview>
  execute(args: ToolArgs, context: ToolContext): Promise<ToolResult | string>
}
export interface ApprovalRequest extends ToolCall {
  runId: string
  round: number
  risk: ToolRisk
  summary: string
  detail?: string
}
export type Approve = (
  request: ApprovalRequest,
  signal: AbortSignal,
) => Promise<boolean | { allow: boolean; note?: string }>

export type UsageCoverage = 'complete' | 'partial' | 'unknown'
export interface Usage {
  /** For a run summary, totals include only the rounds which returned counters. */
  coverage?: UsageCoverage
  input: number
  output: number
  cached: number
  /** Distinguish a reported zero from providers that returned no cache counter. */
  cacheReported?: boolean
  cacheWrite?: number
  reasoning: number
  total: number
}
export type WebMode = 'off' | 'links' | 'search'
export type WebSource = {
  url: string
  title: string
  snippet: string
  date: string
  cited: boolean
  at: { from: number; to: number }[]
}
export interface WebReport {
  calls: number
  sources: WebSource[]
}
/** Location in the ordinary history selection and its source log. The
 * check is local only. Never send a source ID, fingerprint or pointer. */
export interface GoalRef {
  position: number
  index: number
  kind: 'goal' | 'choice' | 'file'
  start: number
  length: number
  check: string
}
/** Local counts for one constructed request. These are planner units,
 * never vendor token usage. No prompt, arguments or tool results are kept. */
export interface ContextMeasure {
  limit: number
  used: number
  fixed: number
  current: number
  images: number
  /** Number of images in this request supplied by an approved project read. */
  reviewedImages?: number
  history: number
  included: number
  omitted: number
  materials: number
  withheld: number
  note: number
  brief?: number
  tools: number
  briefs: number
  skipped: number
  priorReasoning?: number
  /** Sizes only. Never put model reasoning text in a usage receipt. */
  reasoningChars?: { prior: number; task: number }
  /** Only declaration sizes and counts, never schemas or execution authority. */
  toolGroups?: { included: number; deferred: number; chars: number; fullChars: number }
  /** Sizes of the original text snapshots in [D1, D2, …] order. */
  materialSizes?: number[]
  segmented?: number[]
  /** Short excerpts from whole turns that would otherwise not fit. */
  goals?: { chars: number; picked: GoalRef[] }
  /** Cost of the nearest older turn that could not be kept whole. */
  blockedTurn?: number
  /** Local accounting only. Counts refer to this task in execution order.
   * Never store arguments, original tool text, receipts or user notes here. */
  continuation?: {
    groups: ('full' | 'short' | 'receipt' | 'brief' | 'omitted')[]
    argumentChars: number
    carriedArgumentChars: number
    resultChars: number
    clipped: number
    deliveries: number
    checks?: number
    answers: number
    unsuccessful: number
    supplements: number
    supplementChars: number
  }
}
export interface Round {
  context?: ContextMeasure
  /** Effective ceiling in the submitted request, not actual consumption. */
  outputLimit?: number
  web?: WebReport
  /** Start of this model request in Unix milliseconds. Missing on older receipts. */
  startedAt?: number
  round: number
  model: string
  requestId?: string
  usage?: Usage
  elapsedMs: number
  finish: string
}
export interface AuditEntry extends ToolCall {
  /** A local file was prepared from a complete answer without a native tool call. */
  fromText?: boolean
  round: number
  interrupted?: 'pending' | 'running'
  risk: ToolRisk
  status: 'pending' | 'running' | 'success' | 'denied' | 'error' | 'cancelled'
  summary: string
  result?: string
  reference?: string
  taskFiles?: TaskFiles
  decision?: 'allowed' | 'denied'
  decisionAt?: number
  note?: string
  startedAt: number
  endedAt?: number
}

export interface RunRequest {
  web?: WebMode
  id?: string
  route: Route
  messages: Message[]
  mode: Mode
  instructions?: string
  materials?: Material[]
  thinking?: Thinking
  stream?: boolean
  maxRounds?: number
  maxToolCalls?: number
  /** Only for a bounded, single in-chat SVG animation. */
  finalDrawing?: boolean
  maxOutputTokens?: number
  contextChars?: number
  /** Reviewed, local continuity note. It is quoted in user text, never system instructions. */
  contextNote?: string
  /** Local user-authored context for this thread only, separate from any summary. */
  threadBrief?: string
  /** Optional local positions. Not part of the provider wire contract. */
  goalSources?: GoalRef[]
  temperature?: number
}
export type RunEvent = { runId: string; round: number } & (
  | { type: 'start'; model: string; protocol: Protocol; materialChars?: number[] }
  | { type: 'text' | 'reasoning'; delta: string }
  | { type: 'drafting'; name: string; characters: number; total: number }
  | { type: 'tool'; entry: AuditEntry }
  | { type: 'usage'; receipt: Round }
  | { type: 'context'; omittedMessages: number; omittedChars: number }
)
export type ReplyDraft = { name: 'create_work' | 'create_files'; args: ToolArgs }
export interface RunOptions {
  /** Select a subset of already permitted tools, separately for each request.
   * A batch cannot make any new tool callable inside that same response. */
  pendingTool?: (name: string, round: number) => boolean
  /** User additions can only join an already-required follow-up call. */
  supplement?: (round: number) => { text: string; accept: () => boolean } | undefined
  /** Request per-round counts for the local conversation inspector. */
  measureContext?: boolean
  /** Build a new local file from one text response. Never advertise or accept tool calls. */
  onlyReply?: boolean
  draftFromText?: (text: string) => ReplyDraft | undefined
  /** Opt in only for an explicit independent file request with complete answers. */
  answeredDraft?: () => boolean
  signal?: AbortSignal
  onEvent?: (event: RunEvent) => void
  /** One opt-in check after a text-only turn. The correction is part of the original request cap. */
  checkDelivery?: (round: number, reply: string, steps: readonly AuditEntry[]) => string | undefined
  /** Finish a self-contained deliverable on its real local receipt. */
  verifiedFinish?: (steps: readonly AuditEntry[]) => string | undefined
  /** Device-only verifier for an explicitly selected Office goal. Never a
   * provider argument, permission or extra request. */
  finalOffice?: OfficeFinish
  /** Validate a project image handoff immediately before transport. */
  imageContextCurrent?: () => boolean
  /** Persist the current local task at an action boundary without replaying it. */
  checkpoint?: () => Promise<void>
  tools?: readonly Tool[]
  approve?: Approve
}
export type OfficeFormat = 'document' | 'sheet' | 'slides' | 'pdf'
export interface OfficeFinish {
  run: string
  limit: number
  selected: readonly OfficeFormat[]
  /** Return the still missing formats, or undefined if the local state is
   * no longer verifiable. In-flight calls must already have approval. */
  check: (
    steps: readonly AuditEntry[],
    signal: AbortSignal,
    executing?: string,
  ) => Promise<readonly OfficeFormat[] | undefined>
}
export interface RunResult {
  id: string
  status: 'completed' | 'cancelled' | 'limit' | 'error'
  text: string
  reasoning: string
  error?: string
  failure?: import('./failures').RunFailure
  unsupportedTools?: true
  usage: Usage
  rounds: Round[]
  steps: AuditEntry[]
}
export interface EngineOptions {
  transport: Transport
  readSecret: (id: string) => Promise<string | null>
  writeSecret: (id: string, value: string | null) => Promise<void>
  tools?: readonly Tool[]
  approve?: Approve
}
export interface Engine {
  station: StationClient
  setApiKey(route: DirectRoute, key: string | null): Promise<void>
  hasApiKey(route: DirectRoute): Promise<boolean>
  listModels(route: DirectRoute, signal?: AbortSignal): Promise<string[]>
  run(request: RunRequest, options?: RunOptions): Promise<RunResult>
  stop(id: string): void
}
