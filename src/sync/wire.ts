import { maskText } from '../shared/credential-preview'
import { readSlide, type SlidePacket } from '../slide-remote/protocol'
import type { Artifact, ChatEntry, SourceLink, Thread, SharedResult } from '../core/types'
import type { Mode, WebSource } from '../engine'
import { validId } from '../shared/lan'
import { gitLocalOnly } from '../code/repository/agent/names'
import { mcpOperation } from '../mcp/names'
import { npmReview, reviewOnDesktop } from '../code/project-tasks/protocol'
import { localReview as caseReview, localHint as caseHint } from '../code/module-cases/schema'
import { pythonLocalOnly } from '../code/python-project/agent/names'
import type { RemoteInput } from '../core/runner'
import {
  missingPlan,
  projectPlan,
  readPlan,
  readSharedPlan,
  readStepLink,
  validStepRequest,
  type SharedPlan,
  type StepRequest,
} from '../plans/transfer'
import { answerLimit, readQuestions, shareQuestions, pendingQuestion } from '../core/questions'
import { readPlanPacket, type PlanPacket } from './plan-wire'
import {
  isClaim,
  readOffers,
  type FileClaim,
  type FileGrant,
  type FileRequest,
  type FileUpload,
} from './files/protocol'
import { deliveryTool, sharedAnswer } from './files/source'

export type PeerRef = Omit<SourceLink, 'originalId'>
export type SpaceLink = { id: string; title: string; peer: PeerRef; at: number }
export type SpaceHost = SpaceLink & { project: string }
export type RemoteSpace = SpaceLink & { closed?: boolean }
export type Permissions = { share: boolean; autoStart: boolean; review: boolean; recent?: boolean }
export type Peer = PeerRef & {
  platform: 'android' | 'desktop'
  online: boolean
  permission: Permissions
  lastSeen: number
}
export type Snapshot = {
  type: 'thread'
  space?: string
  sharedPlan?: SharedPlan
  historyEnabled?: boolean
  sourceNode?: string
  title: string
  updated: number
  created: number
  items: ChatEntry[]
  thread: string
  mode?: Mode
  skill?: string
  partial: boolean
}
export type Message =
  | Snapshot
  | { type: 'space-share'; space: string; title: string }
  | { type: 'space-end'; space: string }
  | { type: 'space-label'; thread: string; space?: string; previous: number; updated: number }
  | { type: 'space-task'; space: string; mode: Mode; text: string; skill?: string }
  | PlanPacket
  | SlidePacket
  | { type: 'check-link' }
  | { type: 'link-result'; ref: string; access: Permissions }
  | { type: 'command'; thread: string; command: RemoteInput }
  | { type: 'withdraw'; ref: string; files?: FileClaim }
  | { type: 'refresh'; thread: string; guidance?: true; renew?: true }
  | { type: 'earlier'; thread: string; before: string; nonce: string }
  | { type: 'history'; snapshot: Snapshot; before: string; nonce: string }
  | { type: 'unavailable'; thread: string; renew?: true }
  | { type: 'request-recent'; limit: 5 | 10 | 20 }
  | { type: 'request-work'; thread: string; entry: string; work: string }
  | FileRequest
  | { type: 'run-step'; thread: string; part: StepRequest }
  | { type: 'launch'; mode: Mode; text: string; skill?: string }
  | { type: 'handoff'; mode: Mode; text: string; excerpt: string; skill?: string }
  | {
      type: 'notice'
      text: string
      ref: string
      file?: string
      proof?: string
      stage?: 'waiting' | 'running' | 'stopped' | 'declined' | 'confirmed'
    }
  | { type: 'note'; title: string; text: string; excerpt?: boolean }
  | {
      type: 'bundle'
      id: string
      thread?: string
      title: string
      mime: string
      total: number
      part: number
      request?: string
      size: number
      body: string
    }
export type Wire = { v: 1; id: string; time: number; body: Message }
export type HandOff = {
  peer: PeerRef
  space?: string
  part?: StepRequest
  id: string
  when: number
  thread?: string
  text: string
  mode: Mode
  skill?: string
  recent?: 5 | 10 | 20
  renew?: number
  excerpt?: string
  work?: SharedResult & { entry: string }
  files?: FileGrant
  upload?: FileUpload
}
export type DispatchStage =
  | 'sending'
  | 'sent'
  | 'waiting'
  | 'running'
  | 'done'
  | 'stopped'
  | 'failed'
  | 'declined'
  | 'confirmed'
  | 'review'
  | 'unpaired'
export type DispatchRecord = {
  id: string
  space?: string
  fromThread?: string
  peer: PeerRef
  at: number
  title: string
  text: string
  thread?: string
  stage: DispatchStage
  note?: string
  key?: string
  withdraws?: string
  draft?: string
  work?: string
  files?: FileClaim
  proof?: string
  collapsed?: boolean
  progress?: { sent: number; total: number; size: number }
  file?: string
  imported?: Artifact
  importedDeck?: string
}
export type InboxItem = {
  peer: PeerRef
  excerpt?: boolean
  id: string
  thread?: string
  when: number
  title: string
  text: string
  filename?: string
  size?: number
  mime?: string
  read?: boolean
}
export const peerKey = (peer: PeerRef) => [peer.channel, peer.device, peer.linkId].join('/')
export const spaceKey = (peer: PeerRef, space: string) => peerKey(peer) + '/' + space
export const sameLink = (item: SpaceLink, peer: PeerRef, id: string) =>
  item.id === id && peerKey(item.peer) === peerKey(peer)
export const threadSpace = (t: Thread) =>
  t.origin && t.remoteSpace ? spaceKey(t.origin, t.remoteSpace) : undefined
export const inboxKey = (item: InboxItem) => peerKey(item.peer) + '/' + item.id
export const copyPeer = ({ channel, device, name, linkId }: PeerRef): PeerRef => ({
  channel,
  device,
  name,
  linkId,
})
export const linkFor = (peer: PeerRef, thread: string): SourceLink => ({
  ...copyPeer(peer),
  originalId: thread,
})
export const remoteId = (peer: PeerRef, thread: string) => 'paired:' + peerKey(peer) + ':' + thread
export const allowDefault = (): Permissions => ({ share: true, autoStart: false, review: false })
export function redactShare(text: string) {
  return maskText(text)
}
function references(values: WebSource[], length: number) {
  const result: WebSource[] = []
  const urls = new Set<string>()
  let budget = 16000
  for (const item of values) {
    if (
      !item ||
      typeof item.url !== 'string' ||
      item.url.length > 3072 ||
      urls.has(item.url) ||
      redactShare(item.url) !== item.url
    )
      continue
    let url: URL
    try {
      url = new URL(item.url)
    } catch {
      continue
    }
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      Array.from(url.searchParams.keys()).some((k) =>
        /(?:token|passcode|password|access_key|api[_-]?key|signature|^sig$|^auth$)/i.test(k),
      )
    )
      continue
    const at = Array.isArray(item.at)
      ? item.at
          .filter(
            (p) =>
              p &&
              Number.isInteger(p.from) &&
              Number.isInteger(p.to) &&
              p.from >= 0 &&
              p.from < p.to &&
              p.to <= length,
          )
          .slice(0, 6)
          .map((p) => ({ from: p.from, to: p.to }))
      : []
    const source: WebSource = {
      url: url.href,
      title: redactShare(readText(item.title, 200) || url.hostname),
      date: readText(item.date, 30),
      at,
      snippet: '',
      cited: item.cited === true,
    }
    budget -= JSON.stringify(source).length
    if (budget < 0) break
    result.push(source)
    urls.add(item.url)
    if (result.length === 16) break
  }
  return result
}
// References in tool transcripts are local-only. Publish the deck ID for a
// successful, approved creation, never the questions or the user's progress.
export function sharedResults(m: ChatEntry): SharedResult[] {
  if (m.role !== 'assistant') return []
  const results: SharedResult[] = [...(m.artifacts || [])]
  for (const action of m.steps || []) {
    if (
      action.name !== 'create_study_cards' ||
      action.status !== 'success' ||
      action.decision !== 'allowed' ||
      !action.reference?.startsWith('study:')
    )
      continue
    const id = action.reference.slice(6)
    if (!validId(id) || results.some((r) => r.id === id)) continue
    const title = /《(.+)》/.exec(action.summary)?.[1] || '本轮学习卡组'
    results.push({ id, kind: 'study', title })
  }
  return results
}
function syncEntry(m: ChatEntry, peer: Peer, thread: Thread): ChatEntry {
  const item: ChatEntry = {
    id: m.id,
    role: m.role,
    at: m.at,
    text: redactShare(sharedAnswer(m, thread)),
    mode: m.mode,
    model: m.model,
    duration: m.duration,
    usage: m.usage,
    skill: m.skill,
    state: m.state,
    error: m.error && redactShare(m.error),
    info: m.state === 'queued' && thread.queueHold ? '原设备已暂停队列' : m.info,
    origin: m.origin,
    canWithdraw: (m.state === 'queued' && m.sentBy === peerKey(peer)) || undefined,
  }
  if (
    m.windowTask ||
    m.approval?.name.startsWith('computer_') ||
    m.steps?.some((s) => s.name.startsWith('computer_'))
  ) {
    return { id: m.id, role: m.role, at: m.at, text: '该条窗口操作仅在原电脑上可见。', state: m.state }
  }
  if (m.consultOnly) {
    item.consultOnly = true
    if (m.role === 'assistant') {
      item.info = m.state === 'running' ? '原设备正在分工。' : '本轮成员意见仅保存在原设备。'
      item.error = undefined
    }
  }
  if (m.plan) item.plan = projectPlan(thread, m.id, m.plan, redactShare)
  if (m.planStep) item.planStep = readStepLink(m.planStep, redactShare)
  if (m.attachments?.length)
    item.info = [item.info, '含 ' + m.attachments.length + ' 个本机附件，原件未同步。']
      .filter(Boolean)
      .join(' ')
  const results = sharedResults(m)
  if (results.length)
    item.sharedWorks = results
      .slice(-12)
      .map((a) => ({ id: a.id, kind: a.kind, title: redactShare(a.title.slice(0, 110)) }))
  if (m.role === 'assistant') {
    item.questions = shareQuestions(m.questions, redactShare)
    if (pendingQuestion(m)) item.info = '原设备正在等待回答，请在支持任务补答的版本中回复。'
    const sources = m.rounds?.flatMap((r) => r.web?.sources || []) || m.sharedSources || []
    if (sources.length)
      item.sharedSources = references(
        [...sources].sort((a, b) => Number(b.cited) - Number(a.cited)),
        item.text.length,
      )
  }
  if (m.steps?.length)
    item.steps = m.steps
      .slice(-20)
      .map(({ round, id, name, risk, status, summary, startedAt, endedAt }) => ({
        round,
        id,
        name: mcpOperation(name) ? 'mcp__external' : name,
        risk,
        status,
        summary: mcpOperation(name)
          ? '原设备调用外部工具'
          : name === 'read_material'
            ? '原设备查阅附件片段'
            : deliveryTool(name)
              ? name === 'check_page'
                ? '原设备复核网页交互'
                : '交付文件 · 清单仅在原设备核对'
              : name === 'analyze_table'
                ? '原设备本机数据分析'
                : name === 'search_project_chats'
                  ? '原设备核对项目对话'
                  : name === 'consult_team'
                    ? '原设备团队分工'
                    : name === 'query_tasks'
                      ? '原设备本机日程查询'
                      : npmReview({ name, summary })
                        ? '原电脑运行 npm 任务'
                        : redactShare(summary.slice(0, 280)),
        args: {},
        startedAt,
        endedAt,
      }))
  if (caseReview(m.approval)) item.info = caseHint
  else if (npmReview(m.approval)) item.info = reviewOnDesktop
  else if (m.approval) {
    const detail = m.approval.detail || ''
    if (
      m.approval.name !== 'analyze_table' &&
      !gitLocalOnly(m.approval.name) &&
      !mcpOperation(m.approval.name) &&
      !pythonLocalOnly(m.approval.name) &&
      m.approval.name !== 'query_tasks' &&
      m.approval.name !== 'consult_team' &&
      m.approval.name !== 'search_project_chats' &&
      !deliveryTool(m.approval.name) &&
      peer.permission.review &&
      detail.length <= 32000 &&
      redactShare(detail) === detail
    )
      item.approval = { ...m.approval, summary: redactShare(m.approval.summary) }
    else item.info = '需要在原设备上查看并确认操作。'
  }
  return item
}
function fitEntry(item: ChatEntry, limit: number) {
  if (item.text.length <= 78000 && JSON.stringify(item).length <= limit) return item
  const suffix = '\n\n[请在原设备查看全文。]'
  let compact = { ...item, text: suffix }
  if (JSON.stringify(compact).length > limit)
    compact = { ...compact, sharedSources: undefined, steps: undefined }
  if (JSON.stringify(compact).length > limit && item.approval)
    compact = { ...compact, approval: undefined, info: '操作详情较长，请在原设备审批。' }
  const room = limit - JSON.stringify(compact).length
  if (room < 0)
    return { ...compact, text: '', info: '请在原设备查看。', error: undefined, sharedWorks: undefined }
  let low = 0,
    high = Math.min(item.text.length, 78000, room)
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (JSON.stringify(item.text.slice(0, mid)).length - 2 <= room) low = mid
    else high = mid - 1
  }
  compact.text = item.text.slice(0, low) + (low < item.text.length ? suffix : '')
  return compact
}

export function snapshotFor(thread: Thread, peer: Peer, complete: Thread = thread): Snapshot {
  let chars = 0
  const items: ChatEntry[] = []
  for (let i = thread.entries.length - 1; i >= 0; i--) {
    const raw = thread.entries[i]
    if (raw.state === 'queued' && items.length > 5) continue
    const cap =
      raw.state === 'queued'
        ? 3500
        : items.length && items.some((r) => r.state !== 'queued')
          ? 145000 - chars
          : 117000
    if (cap < 1000) break
    const incoming = syncEntry(raw, peer, complete)
    if (
      raw.state !== 'queued' &&
      items.some((r) => r.state !== 'queued') &&
      JSON.stringify(incoming).length > cap &&
      items.length > 1
    )
      break
    const item = fitEntry(incoming, cap)
    const estimate = JSON.stringify(item).length
    if (items.length && (chars + estimate > 145000 || items.length >= 70)) break
    chars += estimate
    items.unshift(item)
  }
  return {
    type: 'thread',
    historyEnabled: true,
    sharedPlan:
      complete === thread && items.length < thread.entries.length
        ? missingPlan(thread, items, redactShare)
        : undefined,
    title: redactShare(thread.title.slice(0, 150)),
    thread: thread.id,
    mode: thread.mode,
    skill: thread.skill,
    updated: thread.updated,
    created: thread.created,
    items,
    partial: items.length < thread.entries.length,
  }
}
function readText(s: unknown, len = 196608) {
  return typeof s === 'string' ? s.slice(0, len) : ''
}
function isMode(s: unknown): s is Mode {
  return s === 'chat' || s === 'execute' || s === 'plan'
}
export function parseWire(text: string): Wire | undefined {
  let v: Wire
  try {
    v = JSON.parse(text)
  } catch {
    return
  }
  if (!v || v.v !== 1 || !validId(v.id) || !Number.isSafeInteger(v.time) || !v.body) return
  const body = v.body
  switch (body.type) {
    case 'slide-live': {
      const packet = readSlide(body)
      if (packet) return { v: 1, time: v.time, id: v.id, body: packet }
      return
    }
    case 'check-link':
      return { v: 1, id: v.id, time: v.time, body: { type: 'check-link' } }
    case 'link-result': {
      if (!validId(body.ref) || !body.access) return
      const { share, review, recent, autoStart } = body.access
      if (![share, review, recent, autoStart].every((x) => typeof x === 'boolean')) return
      return {
        v: 1,
        id: v.id,
        time: v.time,
        body: { type: 'link-result', ref: body.ref, access: { share, review, recent, autoStart } },
      }
    }
    case 'schedule': {
      const packet = readPlanPacket(body)
      if (packet) return { v: 1, time: v.time, id: v.id, body: packet }
      return
    }
    case 'thread': {
      if (
        !validId(body.thread) ||
        !Array.isArray(body.items) ||
        body.items.length > 80 ||
        typeof body.title !== 'string' ||
        !Number.isSafeInteger(body.updated) ||
        !Number.isSafeInteger(body.created)
      )
        return
      const items: ChatEntry[] = []
      for (const m of body.items) {
        if (
          !m ||
          !validId(m.id) ||
          !['assistant', 'user'].includes(m.role) ||
          typeof m.text !== 'string' ||
          !Number.isFinite(m.at)
        )
          return
        const item: ChatEntry = {
          id: m.id,
          plan: readPlan(m.plan, redactShare),
          planStep: readStepLink(m.planStep, redactShare),
          role: m.role,
          at: m.at,
          text: m.text,
          consultOnly: m.consultOnly === true ? true : undefined,
          state: ['done', 'stopped', 'running', 'failed', 'review', 'queued'].includes(m.state || '')
            ? m.state
            : undefined,
          mode: isMode(m.mode) ? m.mode : 'chat',
          error: readText(m.error),
          info: readText(m.info, 1000),
          origin: readText(m.origin, 60),
          canWithdraw: (m.state === 'queued' && m.canWithdraw === true) || undefined,
          model: readText(m.model, 200),
          skill: readText(m.skill, 80),
        }
        if (
          m.usage &&
          [m.usage.input, m.usage.output, m.usage.total, m.usage.cached, m.usage.reasoning].every(
            Number.isFinite,
          )
        )
          item.usage = m.usage
        if (Array.isArray(m.sharedWorks) && m.role === 'assistant')
          item.sharedWorks = m.sharedWorks
            .slice(0, 12)
            .filter(
              (a) =>
                a &&
                validId(a.id) &&
                ['document', 'sheet', 'slides', 'pdf', 'research', 'study'].includes(a.kind) &&
                typeof a.title === 'string',
            )
            .map((a) => ({ id: a.id, title: a.title.slice(0, 140), kind: a.kind }))
        if (Array.isArray(m.sharedSources) && m.role === 'assistant')
          item.sharedSources = references(m.sharedSources.slice(0, 16), m.text.length)
        if (m.sharedFiles && m.role === 'assistant' && item.state === 'done')
          item.sharedFiles = readOffers(m.sharedFiles)
        if (Number.isFinite(m.duration)) item.duration = m.duration
        if (Array.isArray(m.steps))
          item.steps = m.steps
            .filter((s) => s && typeof s.id === 'string' && typeof s.summary === 'string')
            .slice(-20)
            .map((s) => ({
              id: s.id,
              summary: s.summary.slice(0, 300),
              status: s.status,
              name: readText(s.name),
              risk: s.risk,
              round: s.round,
              startedAt: s.startedAt,
              args: {},
            }))
        if (m.role === 'assistant') {
          item.questions = readQuestions(m.questions, redactShare)
          if (pendingQuestion(item)) item.info = undefined
        }
        const a = m.approval
        if (caseReview(a)) item.info = caseHint
        if (npmReview(a)) item.info = reviewOnDesktop
        if (a && (deliveryTool(a.name) || a.name === 'consult_team' || a.name === 'search_project_chats'))
          item.info = '需要在原设备上查看并确认操作。'
        if (
          item.state === 'review' &&
          a &&
          a.runId === m.id &&
          !caseReview(a) &&
          !npmReview(a) &&
          !gitLocalOnly(a.name) &&
          !pythonLocalOnly(a.name) &&
          !deliveryTool(a.name) &&
          a.name !== 'consult_team' &&
          a.name !== 'search_project_chats' &&
          !readText(a.name).startsWith('computer_') &&
          typeof a.id === 'string' &&
          typeof a.summary === 'string' &&
          (a.detail?.length || 0) <= 32000
        )
          item.approval = {
            runId: m.id,
            name: readText(a.name),
            id: a.id,
            summary: a.summary.slice(0, 580),
            detail: readText(a.detail),
            round: a.round,
            risk: a.risk,
            at: a.at,
          }
        items.push(item)
      }
      v.body = {
        type: 'thread',
        historyEnabled: body.historyEnabled === true,
        space: validId(body.space) ? body.space : undefined,
        sharedPlan: readSharedPlan(body.sharedPlan, redactShare),
        thread: body.thread,
        sourceNode: validId(body.sourceNode) ? body.sourceNode : undefined,
        updated: body.updated,
        created: body.created,
        title: body.title.slice(0, 160),
        items,
        skill: readText(body.skill, 80),
        mode: isMode(body.mode) ? body.mode : 'chat',
        partial: !!body.partial,
      }
      return v
    }
    case 'earlier':
      if (validId(body.thread) && validId(body.before) && validId(body.nonce)) return v
      return
    case 'history': {
      if (body.snapshot?.type !== 'thread' || !validId(body.before) || !validId(body.nonce)) return
      const part = parseWire(JSON.stringify({ id: v.id, v: 1, time: v.time, body: body.snapshot }))
      if (part?.body.type !== 'thread') return
      return {
        v: 1,
        id: v.id,
        time: v.time,
        body: { type: 'history', snapshot: part.body, before: body.before, nonce: body.nonce },
      }
    }
    case 'request-recent':
      if ([5, 10, 20].includes(body.limit))
        return { v: 1, id: v.id, time: v.time, body: { type: 'request-recent', limit: body.limit } }
      return
    case 'refresh':
    case 'unavailable':
      if (validId(body.thread)) {
        const request = { type: body.type, thread: body.thread } as Extract<
          Message,
          { type: 'refresh' | 'unavailable' }
        >
        if (body.renew === true) request.renew = true
        if (request.type === 'refresh' && body.type === 'refresh' && body.guidance === true)
          request.guidance = true
        return { v: 1, id: v.id, time: v.time, body: request }
      }
      return
    case 'withdraw':
      if (validId(body.ref) && (body.files === undefined || isClaim(body.files))) return v
      return
    case 'request-files':
      if (isClaim(body, true)) return v
      return
    case 'request-work':
      if (validId(body.thread) && validId(body.entry) && validId(body.work)) return v
      return
    case 'run-step': {
      if (!validId(body.thread) || !validStepRequest(body.part)) return
      const { origin, step, revision, seen } = body.part
      return {
        v: 1,
        id: v.id,
        time: v.time,
        body: { type: 'run-step', thread: body.thread, part: { origin, step, revision, seen } },
      }
    }
    case 'handoff':
      if (
        typeof body.text === 'string' &&
        body.text.trim() &&
        body.text.length <= 14000 &&
        typeof body.excerpt === 'string' &&
        body.excerpt.trim() &&
        body.excerpt.length <= 36000 &&
        isMode(body.mode)
      )
        return {
          v: 1,
          id: v.id,
          time: v.time,
          body: {
            type: 'handoff',
            mode: body.mode,
            text: body.text,
            excerpt: body.excerpt,
            skill: readText(body.skill, 80),
          },
        }
      return
    case 'space-share':
      if (
        validId(body.space) &&
        typeof body.title === 'string' &&
        body.title.trim() &&
        body.title.length <= 96
      )
        return {
          v: 1,
          time: v.time,
          id: v.id,
          body: { type: 'space-share', space: body.space, title: redactShare(body.title.trim()) },
        }
      return
    case 'space-end':
      if (validId(body.space))
        return { v: 1, time: v.time, id: v.id, body: { type: 'space-end', space: body.space } }
      return
    case 'space-label':
      if (
        validId(body.thread) &&
        (body.space === undefined || validId(body.space)) &&
        Number.isSafeInteger(body.previous) &&
        Number.isSafeInteger(body.updated) &&
        body.updated > body.previous
      )
        return {
          v: 1,
          time: v.time,
          id: v.id,
          body: {
            type: 'space-label',
            thread: body.thread,
            space: body.space,
            previous: body.previous,
            updated: body.updated,
          },
        }
      return
    case 'space-task':
      if (
        validId(body.space) &&
        typeof body.text === 'string' &&
        body.text.trim() &&
        body.text.length <= 60000 &&
        isMode(body.mode)
      )
        return {
          v: 1,
          time: v.time,
          id: v.id,
          body: {
            type: 'space-task',
            space: body.space,
            mode: body.mode,
            text: body.text.trim(),
            skill: readText(body.skill, 80),
          },
        }
      return
    case 'launch':
      if (
        typeof body.text === 'string' &&
        body.text.trim() &&
        body.text.length <= 60000 &&
        isMode(body.mode)
      )
        return { ...v, body: { ...body, skill: readText(body.skill, 80) } }
      return
    case 'command': {
      const c = body.command
      if (!validId(body.thread) || !c) return
      if (
        c.kind === 'reply' &&
        validId(c.id) &&
        c.id === v.id &&
        typeof c.text === 'string' &&
        c.text.trim() &&
        c.text.length <= 60000
      )
        return v
      if (c.kind === 'stop' && validId(c.run)) return v
      if (
        c.kind === 'answer' &&
        validId(c.run) &&
        validId(c.id) &&
        (c.answer === null ||
          (typeof c.answer === 'string' && c.answer.trim() && c.answer.length <= answerLimit))
      )
        return v
      if (
        c.kind === 'decision' &&
        validId(c.run) &&
        typeof c.id === 'string' &&
        typeof c.allow === 'boolean' &&
        (!c.note || typeof c.note === 'string')
      )
        return v
      return
    }
    case 'notice':
      if (typeof body.text === 'string' && validId(body.ref) && (!body.file || validId(body.file))) return v
      return
    case 'note':
      if (
        typeof body.text === 'string' &&
        typeof body.title === 'string' &&
        (body.excerpt === undefined ||
          (body.excerpt === true && body.text.length <= 36000 && body.title.length <= 120))
      )
        return v
      return
    case 'bundle':
      if (
        validId(body.id) &&
        (body.request === undefined || validId(body.request)) &&
        (body.thread === undefined || validId(body.thread)) &&
        Number.isSafeInteger(body.part) &&
        Number.isSafeInteger(body.total) &&
        body.part >= 0 &&
        body.part < body.total &&
        body.total <= 64 &&
        typeof body.title === 'string' &&
        typeof body.mime === 'string' &&
        typeof body.body === 'string' &&
        body.body.length <= 490000 &&
        typeof body.size === 'number' &&
        body.size <= 16 * 1024 * 1024 &&
        body.size > 0
      )
        return v
  }
}
