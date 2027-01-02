import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { ChatEntry, Thread } from '../core/types'
import { editable } from '../share-pictures/privacy'
import { mask, noUrl, maxEditable } from '../share-pictures/model'

/** Owned by one local Thread. Neither a message nor a saved tool instruction. */
export type LocalContext = {
  version: 1
  id: string
  thread: string
  at: number
  covered: string[]
  text: string
  /** Reviewed tail only. Later questions follow the normal history rules. */
  recent?: { count: number; through: number; check: string }
}

/** Index ranges refer to the conversation before this question. Do not
 * keep a second copy of the messages, private note or any hidden fields. */
export type HistoryRange = 'recent' | 'single'
export const rangeNames = { all: '连续对话', recent: '最近 3 轮', single: '不带上文' } as const

export type ContextSources = {
  version: 1
  user: string
  before: number
  range?: HistoryRange
  /** The user entry can later grow when a queued supplement is accepted. */
  initialChars?: number
  order: number
  ranges: number[]
  cut: number
  noteId?: string
  noteChars?: number
  brief?: { id: string; chars: number }
  guide?: { count: number; chars: number }
  stale?: boolean
}
export const noteLimit = 8000
export const number = (n: number) => n.toLocaleString('zh-CN')
export const occupied = (t: Thread) =>
  t.entries.some((m) => m.state === 'queued' || m.state === 'review' || m.state === 'running')

export type Exclusion = 'window' | 'remote' | 'independent' | 'partial' | 'long' | 'empty' | 'imported'
export const reasons: Record<Exclusion, string> = {
  window: '窗口操作',
  remote: '跨设备消息',
  imported: '导入记录',
  independent: '独立请求',
  partial: '未完成问答',
  long: '超长正文',
  empty: '无可用正文',
}
export function privateReason(m: ChatEntry): Exclusion | undefined {
  if (m.importedFrom) return 'imported'
  if (
    m.windowTask ||
    m.approval?.name?.startsWith('computer_') ||
    m.steps?.some((s) => s.name?.startsWith('computer_'))
  )
    return 'window'
  if (
    m.contextForeign ||
    m.origin ||
    m.sentBy ||
    m.canWithdraw ||
    m.sharedFiles?.length ||
    m.sharedWorks?.length
  )
    return 'remote'
  if (m.consultOnly || m.writing || m.writingResult || m.onlyReply) return 'independent'
}
export function protectedTurn(m: ChatEntry) {
  return !!privateReason(m)
}
export function blocked(thread: Thread, user: ChatEntry) {
  return !!thread.origin || protectedTurn(user)
}

/** Keep the previous permission model. Only plain, visible text is eligible
 * for a local recap. The current request and its explicit files are separate. */
const opaque =
  /\b(?:AKIA[A-Z0-9]{14,}|ASIA[A-Z0-9]{14,}|AIza[\w-]{24,}|sk-[\w.-]{4,}|(?:gh[pousr]_|github_pat_|nap_|glpat-|xox[baprs]-)[a-z0-9._-]{5,}|[a-zA-Z0-9_+/\-=]{34,})\b/gi
const credentials =
  /(?:密码|口令|验证码|私钥|密钥|访问令牌|授权码|提取码|共享令牌|\b(?:api[ _-]?key|pass(?:word|code|wd)|pwd|access[ _-]?token|private[ _-]?key|secret|authorization|cookie|x-api-key|token)\b)[\s"'\x60_*：:=】]|(?:^|\s)(?:bearer|basic)\s/i
const variable =
  /\b(?:[a-z0-9-]{1,36}_){0,8}(?:api_key|access_key(?:_id)?|secret(?:_key)?|client_secret|private_key|password|token|access_token|refresh_token)\s*["']?\s*[:=]/i
const audit =
  /(?:<\s*\/?(?:tool_call|tool_result|function_call|system)\b|\b(?:tool_call_id|tool_calls?|tool_result|reasoning_content|function_call(?:_output)?|computer_observe|computer_act)\b|(?:审批|授权|执行权限|允许操作)[：:]|["'](?:approval|grants?|permission|authorization|command)["']\s*:)/i
export function cleaned(raw: string): string {
  // Do not examine an unbounded transcript or truncate inside a private block.
  if (!raw || raw.length > maxEditable) return ''
  try {
    const value = editable(
      raw
        .replace(
          /<(tool_call|tool_result|function_call|reasoning_content|system)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
          '',
        )
        .replace(
          /^[ \t]{0,16}[\x60~]{3,18}[^\n]*\n[\s\S]*?(?:^[ \t]{0,16}[\x60~]{3,}.*$|(?![\s\S]))/gm,
          '〔代码略〕',
        ),
    )
    let continuation = false
    return value
      .split(/\r?\n/)
      .map((line) => {
        if (!line.trim()) return ''
        const hide = credentials.test(line) || variable.test(line)
        const previous = continuation
        continuation = hide && /[：:=]\s*$/u.test(line)
        if (previous || hide || audit.test(line)) return mask
        return line
          .replace(/(?:https?:\/\/|www\.)[^\s<>"'，。；、？！）\])]+/gi, noUrl)
          .replace(opaque, mask)
      })
      .join('\n')
      .trim()
  } catch {
    return ''
  }
}
export function usable(value: string) {
  return !!value.replace(/〔(?:已遮盖|代码略|图片略|网址略)〕/g, '').trim()
}

const cache = new WeakMap<ChatEntry, { raw: string; text: string; check?: string }>()
export function excerpt(entry: ChatEntry): string {
  if (privateReason(entry) || !entry.text || entry.text.length > maxEditable) return ''
  const previous = cache.get(entry)
  if (previous?.raw === entry.text) return previous.text
  const text = cleaned(entry.text)
  cache.set(entry, { raw: entry.text, text })
  return text
}

/** A protected request also excludes its response, even when only the
 * request carries the device / window marker. */
export type Pair = { user: number; answer: number; reason?: Exclusion }
export function pairs(log: ChatEntry[], start = 0, end = log.length): Pair[] {
  const out: Pair[] = []
  for (let i = start; i < end;) {
    const q = log[i]
    if (q.role !== 'user') {
      out.push({ user: -1, answer: i, reason: privateReason(q) || 'partial' })
      i++
      continue
    }
    const j = i + 1 < end && log[i + 1].role === 'assistant' ? i + 1 : -1
    const a = j < 0 ? undefined : log[j]
    let reason = privateReason(q) || (a && privateReason(a))
    if (!reason && (q.freshTurn || a?.freshTurn)) reason = 'independent'
    if (!reason) {
      if (!a || (q.state && q.state !== 'done') || (a.state && a.state !== 'done')) reason = 'partial'
      else if (q.text.length > maxEditable || a.text.length > maxEditable) reason = 'long'
      else if (!q.text.trim() || !a.text.trim()) reason = 'empty'
    }
    out.push({ user: i, answer: j, reason })
    i += a ? 2 : 1
  }
  return out
}

export type RecentTurn = { user: number; answer: number; question: string; response: string }

export function specialised(m: ChatEntry) {
  return !!(
    m.interrupted ||
    m.plan ||
    m.planStep ||
    m.consult ||
    m.attachments?.some((f) => f.analysis || f.sourceVersion || f.work?.focused)
  )
}

/** Match the recap branch of inputForTurn, including short replies such as
 * “好的” that cannot stand alone as highlight sentences. Never select across
 * a specialised turn which that branch would then include as ordinary text. */
export function recentTurns(thread: Thread, start: number, end = thread.entries.length): RecentTurn[] {
  if (
    thread.origin ||
    thread.originNode ||
    thread.sourceUnavailable ||
    thread.remoteSpace ||
    thread.historyGaps?.length
  )
    return []
  const turns: RecentTurn[] = []
  const log = thread.entries
  const rows = pairs(log, start, end)
  for (let i = rows.length - 1; i >= 0 && turns.length < 3; i--) {
    const { user, answer, reason } = rows[i]
    if (reason) continue
    const q = log[user],
      a = log[answer]
    const question = excerpt(q),
      response = excerpt(a)
    if (!usable(question) || !usable(response)) continue
    if (specialised(q) || specialised(a)) break
    turns.unshift({ user, answer, question, response })
  }
  return turns
}

const digest = (value: unknown[]) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(value))))

// Forecasting runs on each draft edit. Do not re-hash long unchanged answers.
function textCheck(entry: ChatEntry, value: string) {
  if (value.length < 1024) return value
  const item = cache.get(entry)
  if (!item || item.text !== value) return digest([value])
  return (item.check ??= digest([value]))
}

/** No second copy of the recent messages. Check the *visible* text, their
 * positions and local scope before using them, including after a restart. */
export function recentCheck(thread: Thread, turns: RecentTurn[], through = thread.entries.length) {
  return digest([
    thread.id,
    thread.project,
    thread.workspace?.id,
    through,
    ...turns.map(({ user, answer, question, response }) => [
      user,
      thread.entries[user].id,
      textCheck(thread.entries[user], question),
      answer,
      thread.entries[answer].id,
      textCheck(thread.entries[answer], response),
    ]),
  ])
}

function matchesRecent(thread: Thread, note: LocalContext, end: number) {
  const r = note.recent
  if (r === undefined) return true
  const cut = note.covered.length
  if (
    !r ||
    !Number.isSafeInteger(r.count) ||
    r.count < 1 ||
    r.count > 3 ||
    !Number.isSafeInteger(r.through) ||
    r.through < cut + 2 * r.count ||
    r.through > end
  )
    return false
  // An orphan question at the old edge must not acquire a new answer.
  if (
    r.through < end &&
    thread.entries[r.through - 1].role === 'user' &&
    thread.entries[r.through].role === 'assistant'
  )
    return false
  const turns = recentTurns(thread, cut, r.through)
  return (
    turns.length === r.count && turns[0].user === cut && recentCheck(thread, turns, r.through) === r.check
  )
}

export type Boundary = { state: 'plain' | 'active' | 'invalid'; cut: number; note?: LocalContext }
export function boundary(thread: Thread, end = thread.entries.length): Boundary {
  const note = thread.localContext
  if (!note) return { state: 'plain', cut: 0 }
  if (
    !thread.origin &&
    note.version === 1 &&
    note.thread === thread.id &&
    note.id &&
    typeof note.text === 'string' &&
    note.text.length <= noteLimit &&
    usable(note.text) &&
    cleaned(note.text) === note.text &&
    Array.isArray(note.covered) &&
    note.covered.length > 0 &&
    note.covered.length <= end &&
    note.covered.every((id, i) => thread.entries[i]?.id === id) &&
    matchesRecent(thread, note, end)
  )
    return { state: 'active', cut: note.covered.length, note }
  // A removed boundary must never cause a fallback to the full conversation.
  return { state: 'invalid', cut: end }
}

// Detect a reordered or replaced prefix when re-opening a receipt. This
// small display check uses identifiers only. Sending is governed by the
// exact ID list in boundary(), independently of this check.
function orderOf(log: ChatEntry[], before: number) {
  let order = 2166136261
  for (let i = 0; i < before; i++) {
    const item = log[i]
    for (let j = 0; j < item.id.length; j++) order = Math.imul(order ^ item.id.charCodeAt(j), 16777619)
    order = Math.imul(order ^ (item.role === 'user' ? 1 : 2), 16777619)
  }
  return order >>> 0
}

export function sources(
  log: ChatEntry[],
  user: string,
  before: number,
  positions: number[],
  b: Boundary,
): ContextSources {
  const ranges: number[] = []
  for (const i of positions) {
    const end = ranges.length - 1
    if (end >= 0 && ranges[end] === i) ranges[end]++
    else ranges.push(i, i + 1)
  }
  return {
    version: 1,
    user,
    before,
    ...(log[before]?.id === user ? { initialChars: log[before].text.length } : {}),
    order: orderOf(log, before),
    ranges,
    cut: b.cut,
    noteId: b.note?.id,
    noteChars: b.note?.text.length,
    stale: b.state === 'invalid' || undefined,
  }
}

export function positionsOf(source: ContextSources, before: number, log: ChatEntry[]) {
  if (
    source.version !== 1 ||
    source.before !== before ||
    !Array.isArray(source.ranges) ||
    source.ranges.length % 2 ||
    source.order !== orderOf(log, before)
  )
    return
  const points: number[] = []
  let at = 0
  for (let n = 0; n < source.ranges.length; n += 2) {
    const from = source.ranges[n],
      to = source.ranges[n + 1]
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < at || to <= from || to > before)
      return
    for (let i = from; i < to; i++) points.push(i)
    at = to
  }
  return points
}
