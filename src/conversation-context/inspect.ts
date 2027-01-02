import type { Attachment, Binding, ChatEntry, ComposerMode, Thread } from '../core/types'
import type { ContextMeasure, Mode, Protocol, Round, StationSnapshot, WebMode } from '../engine/contracts'
import { inputForTurn, unanswered } from '../core/history'
import { freshRequest, withoutDirective } from './fresh'
import { modeForDraft, requestRoute } from '../core/task-mode'
import { selectedLimits } from '../core/model-limits'
import { buildPrompt, clip } from '../engine/context'
import { webCapability } from '../engine/web-sources'
import { dynamicOverhead, ordinaryOverhead } from './estimate'
import { goalSources } from './goals'
import {
  boundary,
  cleaned,
  excerpt,
  pairs,
  positionsOf,
  protectedTurn,
  reasons,
  type ContextSources,
  type Exclusion,
} from './policy'

export type ContextDraft = {
  draft: string
  mode: ComposerMode
  attachments: Attachment[]
  web?: WebMode
  skillId?: string
}
export type PreviewOptions = {
  owner?: string
  draft: ContextDraft
  binding?: Binding
  snapshot?: StationSnapshot
  windowOpen?: boolean
}
export type RowState = 'kept' | 'budget' | 'covered' | 'other'
export const rowNames: Record<RowState, string> = {
  kept: '带入',
  budget: '容量略去',
  covered: '整理前',
  other: '未选入',
}
export type Row = { index: number; state: RowState; reason?: string; hidden?: boolean; goal?: boolean }
export type FileRow = {
  name: string
  index: number
  used?: number
  length?: number
  previous?: number
  origin?: number
  from: '本轮' | '上文' | '计划' | '来源未确认'
}
export type Report = {
  source: ContextSources
  measure: ContextMeasure
  files: FileRow[]
  rows?: Row[]
  note?: string
  brief?: string
  calibrated?: boolean
  ordinary?: boolean
  draftEmpty?: boolean
  mode?: Mode
  protocol?: Protocol
}
export const modeLabels: Record<Mode, string> = { chat: '对话', execute: '执行', plan: '规划' }

export function labels(log: ChatEntry[], end = log.length) {
  const hidden = new Map<number, Exclusion>()
  for (const { user, answer, reason } of pairs(log, 0, end)) {
    if (reason === 'remote' || reason === 'window' || reason === 'independent') {
      if (user >= 0) hidden.set(user, reason)
      if (answer >= 0) hidden.set(answer, reason)
    }
  }
  return hidden
}

// Ranges are compressed once per reply, counts once per model request. A
// failed alignment must not be presented as evidence for a different turn.
function ledger(
  log: ChatEntry[],
  before: number,
  source: ContextSources,
  measure: ContextMeasure,
  hidden: Map<number, Exclusion>,
) {
  const positions = positionsOf(source, before, log)
  if (
    !positions ||
    positions.length !== measure.included + measure.omitted ||
    log[before]?.id !== source.user
  )
    return
  const rows: Row[] = []
  let next = 0
  for (let i = 0; i < before; i++) {
    const entry = log[i],
      skip = hidden.get(i)
    let state: RowState = 'other'
    if (positions[next] === i) {
      state = next < measure.omitted ? 'budget' : 'kept'
      next++
    } else if (i < source.cut) state = 'covered'
    const reason = skip
      ? reasons[skip]
      : state === 'covered'
        ? source.stale
          ? '记录已变化'
          : '原文不再单独发送'
        : state === 'other'
          ? !entry.text.trim()
            ? '无正文'
            : source.range
              ? '未在所选上文范围内'
              : unanswered(entry, log[i + 1])
                ? '未完成的提问'
                : source.noteId
                  ? '未构成可用问答'
                  : '状态或来源不符'
          : entry.plan || entry.questions?.some((q) => q.answer)
            ? source.noteId
              ? '仅正文'
              : '含计划或补答'
            : undefined
    const goal = state === 'budget' && measure.goals?.picked.some((p) => p.index === i)
    rows.push({ index: i, state, reason, hidden: !!skip, ...(goal && { goal: true }) })
  }
  return rows
}
type Ref = { entry: string; file: string }
function report(
  log: ChatEntry[],
  before: number,
  source: ContextSources,
  measure: ContextMeasure,
  refs: Ref[],
  lengths: (number | undefined)[],
  thread: Thread,
): Report {
  const hidden = labels(log, before)
  const rows = ledger(log, before, source, measure, hidden)
  const indexes = new Map<string, number>()
  for (let i = 0; i <= before; i++) indexes.set(log[i].id, indexes.has(log[i].id) ? -1 : i)
  const files: FileRow[] = refs.map(({ entry, file }, index) => {
    const i = indexes.get(entry)
    const origin =
      rows && i !== undefined && i >= 0 && !hidden.has(i) && !protectedTurn(log[i]) ? log[i] : undefined
    const attached = origin?.attachments?.filter((f) => f.id === file) ?? []
    const planned = origin?.plan?.materials?.filter((f) => f.id === file) ?? []
    const matches = [...attached, ...planned]
    const length = measure.materialSizes?.[index]
    const used = lengths[index]
    const valid =
      typeof used === 'number' &&
      Number.isSafeInteger(used) &&
      used >= 0 &&
      (length === undefined || used <= length)
    const item =
      matches.length === 1 &&
      (length === undefined || matches[0].text?.length === length) &&
      (!valid || used <= (matches[0].text?.length ?? 0))
        ? matches[0]
        : undefined
    return {
      name: item ? clip(cleaned(item.name) || '文字资料', 120, '…') : '资料已变化、受限或无法唯一定位',
      index,
      used: valid ? used : undefined,
      length: length ?? item?.text?.length,
      origin: item ? i : undefined,
      from: !item ? '来源未确认' : i === before ? '本轮' : attached.length ? '上文' : '计划',
    }
  })
  const b = boundary(thread)
  const note = b.note && measure.note && source.noteId === b.note.id ? b.note.text : undefined
  const brief =
    measure.brief &&
    source.brief &&
    thread.brief?.id === source.brief.id &&
    thread.brief.ownerThread === thread.id
      ? thread.brief.text
      : undefined
  return { source, measure, rows, files, note, brief }
}

function recentFixed(
  thread: Thread,
  mode: Mode,
  binding: Binding,
  protocol: Protocol,
  skill?: string,
  web?: WebMode,
) {
  for (let i = thread.entries.length - 1; i >= 1; i--) {
    const a = thread.entries[i],
      q = thread.entries[i - 1]
    if (
      a.role !== 'assistant' ||
      q.role !== 'user' ||
      a.mode !== mode ||
      a.requestProtocol !== protocol ||
      a.skill !== skill ||
      q.bindingId !== binding.id ||
      q.web !== web ||
      a.model !== binding.route.model
    )
      continue
    const head = a.rounds?.[0]?.context?.fixed
    if (head !== undefined && head > 0 && Number.isSafeInteger(head)) return head
  }
}

/** Local dry estimate. Reuse the runner's model, mode, text history and
 * material selector and the exact first-round budget planner. Never
 * obtain grants, run a turn or read the file system. */
export function forecast(
  thread: Thread,
  { draft, binding, snapshot, windowOpen, owner }: PreviewOptions,
): Report {
  if (!binding) throw Error('当前模型方案不可用。仍可在本机整理和回查。')
  if (thread.origin) throw Error('请在原设备查看对话范围。')
  const fresh = freshRequest(draft.draft)
  const prompt = withoutDirective(draft.draft)
  const mode = modeForDraft({ ...draft, draft: prompt }, !!thread.workspace, windowOpen)
  const route = requestRoute(binding.route, mode, snapshot)
  const web = mode === 'chat' && webCapability(binding.route) ? (draft.web ?? 'off') : 'off'
  const value = prompt.trim()
  const files = draft.attachments
  const isEmpty = !value && !files.length
  const text =
    value ||
    (files.length
      ? files.some((a) => a.analysis)
        ? '请对选中的表做本机描述统计。'
        : '请阅读附件并整理要点。'
      : '…')
  const entry: ChatEntry = {
    id: crypto.randomUUID(),
    bindingId: binding.id,
    requestProtocol: route.protocol,
    at: Date.now(),
    role: 'user',
    text,
    mode,
    composerMode: draft.mode,
    web,
    skill: draft.skillId,
    attachments: files,
    freshTurn: fresh || undefined,
    usePriorMaterials: !fresh && thread.usePriorMaterials !== false,
    windowTask:
      !!windowOpen && mode !== 'chat' && !files.some((f) => f.analysis || f.work || f.sourceVersion),
  }
  if (entry.windowTask) throw Error('本轮涉及窗口授权，不提供内容预览。可在窗口操作结束后再整理。')
  const log = [...thread.entries, entry]
  const input = inputForTurn(
    { ...thread, entries: log },
    entry,
    route.model,
    thread.usePriorMaterials !== false,
  )
  const { messages, materials, contextNote, contextSources, references } = input
  if (!contextSources) throw Error('本轮范围不可用。')
  const simulated = { ...thread, entries: log }
  const request = {
    route,
    contextChars: selectedLimits(binding.limits, binding.route)?.contextChars,
    mode,
    materials,
    messages,
    contextNote,
    threadBrief: input.threadBrief,
    web,
    goalSources: owner
      ? goalSources(simulated, simulated, contextSources, { owner, binding }, messages)
      : undefined,
  }
  const ordinary = input.evidence.length
    ? undefined
    : ordinaryOverhead(thread, entry, route.protocol, materials.length)
  const base = buildPrompt(request, [], ordinary ?? 2, mode === 'chat')
  const last =
    ordinary === undefined
      ? recentFixed(thread, mode, binding, route.protocol, draft.skillId, web)
      : undefined
  const extra = last
    ? Math.max(0, last - base.measure.fixed)
    : ordinary === undefined
      ? dynamicOverhead(thread, entry, route)
      : 0
  const projected = extra ? buildPrompt(request, [], 2 + extra, mode === 'chat') : base
  return {
    ...report(
      log,
      log.length - 1,
      contextSources,
      projected.measure,
      references,
      projected.materialChars,
      thread,
    ),
    draftEmpty: isEmpty,
    mode,
    ordinary: ordinary !== undefined,
    calibrated: !!last,
    protocol: route.protocol,
  }
}

export function actual(thread: Thread, answer: ChatEntry, round: Round): Report | undefined {
  if (thread.origin || !round.context || !answer.contextSources || protectedTurn(answer)) return
  const i = thread.entries.findIndex((m) => m.id === answer.id)
  if (i < 1 || protectedTurn(thread.entries[i - 1])) return
  const refs = answer.materialRefs ?? []
  const value = report(
    thread.entries,
    i - 1,
    answer.contextSources,
    round.context,
    refs,
    refs.map((r) => r.lengths[round.round - 1]),
    thread,
  )
  if (round.round > 1)
    for (const file of value.files) {
      const previous = refs[file.index].lengths[round.round - 2]
      if (
        Number.isSafeInteger(previous) &&
        previous >= 0 &&
        (file.length === undefined || previous <= file.length)
      )
        file.previous = previous
    }
  return {
    ...value,
    mode: answer.mode,
    protocol: answer.requestProtocol,
  }
}
/** Reconstruct the reviewed question prefix for this request only. An
 * accepted queue item is appended to the original entry afterwards. */
export function questionAt(entry: ChatEntry, source: ContextSources, measure: ContextMeasure) {
  if (protectedTurn(entry) || entry.id !== source.user) return ''
  const text = entry.text
  const marker = '\n\n【用户补充 · 第 '
  const end = source.initialChars
  if (end === undefined) return text.includes(marker) ? '' : excerpt(entry)
  const carry = measure.continuation
  const total = end + (carry?.supplementChars ?? 0) + 2 * (carry?.supplements ?? 0)
  if (
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(total) ||
    end < 0 ||
    end > total ||
    total > text.length ||
    (end < text.length && !text.startsWith(marker, end)) ||
    (total < text.length && !text.startsWith(marker, total))
  )
    return ''
  return excerpt({ ...entry, text: text.slice(0, total) })
}
export function rowText(log: ChatEntry[], row: Row) {
  if (row.hidden) return '受限消息，隐藏正文'
  const entry = log[row.index]
  return excerpt(entry) || (entry.text.length ? '正文过长或已隐藏' : '没有可预览的正文')
}
