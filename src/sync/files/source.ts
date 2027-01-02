import { mcpOperation } from '../../mcp/names'
import type { ChatEntry, Thread } from '../../core/types'
import { npmReview, reviewOnDesktop } from '../../code/project-tasks/protocol'
import { localReview as caseReview, localHint as caseHint } from '../../code/module-cases/schema'
import { checkedFiles, type FileSet, type Source } from '../../delivery/files'
import { sourceSets } from '../../delivery/source-review'
import { validId } from '../../shared/lan'
import { digest } from '../../transfer/shared'
import type { Snapshot } from '../wire'
import { MAX_OFFERS, OFFER_MS, type FileGrant, type FileOffer } from './protocol'

export const deliveryTool = (name: string) =>
  name === 'create_files' || name === 'revise_files' || name === 'present_files' || name === 'check_page'
const localText = '【文件正文仅在原设备可见】'
const encoder = new TextEncoder()

// Compatibility replies can contain the complete delivery twice (the original
// answer and the recovered tool result). Do not stream the raw copy first.
export function sharedAnswer(entry: ChatEntry, thread: Thread) {
  const { text, role, state, outputs } = entry
  if (role !== 'assistant' || !text) return text
  const marker = /(?:\x60{3}|~{3}|^\s*<(?:svg|html|\?xml|!doctype)\b)/i
  const streamed = state === 'running' || state === 'review'
  const delivered =
    outputs?.length ||
    deliveryTool(entry.approval?.name || '') ||
    entry.steps?.some((s) => deliveryTool(s.name))
  if (!delivered && (!marker.test(text) || (!streamed && !sourceSets(thread, entry).length))) return text
  if (/^\s*<(?:svg|html|\?xml|!doctype)\b/i.test(text)) return localText
  let answer = text
  if (marker.test(answer)) {
    const lines: string[] = []
    let fence = ''
    for (const line of answer.split(/\r?\n/)) {
      if (fence) {
        if (line.trim().startsWith(fence) && !line.trim().split(fence[0]).join('')) fence = ''
        continue
      }
      const start = /^\s*(\x60{3,}|~{3,})/.exec(line)
      if (start) {
        fence = start[1]
        lines.push(localText)
      } else lines.push(line)
    }
    answer = lines.join('\n')
  }
  for (const set of outputs || []) {
    for (const file of set.files) {
      const content = file.text.trim().replace(/\r\n/g, '\n')
      if (content && answer.replace(/\r\n/g, '\n').includes(content)) return localText
    }
  }
  return answer
}

// Older, already queued snapshots can contain a raw recovered reply or a
// pre-delivery review. Redact in place without incorporating newer messages.
export function protectQueued(packet: Snapshot, thread?: Thread) {
  if (!thread || thread.origin || thread.private) return
  const entries = new Map(thread.entries.map((e) => [e.id, e]))
  for (const m of packet.items) {
    if (m.role !== 'assistant') continue
    m.text = sharedAnswer({ ...m, outputs: entries.get(m.id)?.outputs }, thread)
    if (caseReview(m.approval)) {
      m.approval = undefined
      m.info = caseHint
    }
    if (npmReview(m.approval)) {
      m.approval = undefined
      m.info = reviewOnDesktop
    }
    if (
      m.approval &&
      (deliveryTool(m.approval.name) ||
        mcpOperation(m.approval.name) ||
        m.approval.name === 'consult_team' ||
        m.approval.name === 'search_project_chats')
    ) {
      m.approval = undefined
      m.info = '需要在原设备上查看并确认操作。'
    }
    for (const step of m.steps || []) {
      delete step.taskFiles
      if (mcpOperation(step.name)) {
        step.name = 'mcp__external'
        step.summary = '原设备调用外部工具'
        step.args = {}
        step.result = undefined
        step.reference = undefined
        continue
      }
      if (caseReview(step)) {
        step.args = {}
        step.result = undefined
        step.reference = undefined
        continue
      }
      if (npmReview(step)) {
        step.args = {}
        step.result = undefined
        step.reference = undefined
        step.summary = '原电脑运行 npm 任务'
        continue
      }
      if (step.name === 'check_page') {
        step.args = {}
        step.result = undefined
        step.reference = undefined
        step.summary = '原设备复核网页交互'
        continue
      }
      if (step.name === 'consult_team' || step.name === 'search_project_chats') {
        step.args = {}
        step.result = undefined
        step.reference = undefined
        step.summary = step.name === 'consult_team' ? '原设备团队分工' : '原设备核对项目对话'
      }
      if (deliveryTool(step.name)) step.summary = '交付文件 · 清单仅在原设备核对'
    }
  }
}

function candidates(thread: Thread, entry: ChatEntry) {
  if (
    thread.origin ||
    thread.private ||
    entry.approval ||
    entry.windowTask ||
    entry.steps?.some((s) => s.name.startsWith('computer_'))
  )
    return []
  const steps = entry.steps?.filter((s) => s.name === 'create_files' || s.name === 'revise_files')
  const sets = sourceSets(thread, entry)
  return sets.filter(
    (set, i) =>
      !set.localCopy &&
      validId(set.id) &&
      sets.findIndex((s) => s.id === set.id) === i &&
      (!steps?.length ||
        steps.some(
          (s) => s.status === 'success' && s.decision === 'allowed' && s.reference === 'files:' + set.id,
        )),
  )
}

export function verifiedFiles(files: Source[]) {
  const clean = checkedFiles(files)
  for (let i = 0; i < clean.length; i++) {
    const name = clean[i].path
    if (name !== files[i].path || /\p{Cs}/u.test(clean[i].text))
      throw Error('文件名或文字无法原样传递，请在原设备核对。')
    if (
      clean.some((other) =>
        other.path
          .normalize('NFC')
          .toLowerCase()
          .startsWith(name.normalize('NFC').toLowerCase() + '/'),
      )
    )
      throw Error('文件与文件夹名称冲突，请在原设备核对。')
  }
  return clean
}
export function describe(files: Source[]): Pick<FileOffer, 'count' | 'kind' | 'size'> {
  return {
    count: files.length,
    kind: files.some((f) => /\.html?$/i.test(f.path)) ? 'web' : 'files',
    size: files.reduce((sum, f) => sum + encoder.encode(f.text).length, 0),
  }
}
function revision(set: FileSet) {
  return digest(encoder.encode(JSON.stringify([set.id, set.title, set.files])))
}
export function identical(a: FileSet, b: FileSet) {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.files.length === b.files.length &&
    a.files.every((file, index) => file.path === b.files[index].path && file.text === b.files[index].text)
  )
}
function snapshot(raw: FileSet): FileSet {
  return { id: raw.id, title: raw.title, files: verifiedFiles(raw.files) }
}
export function currentSet(thread: Thread | undefined, grant: FileGrant) {
  const entry = thread?.entries.find((m) => m.id === grant.entry)
  const set =
    thread &&
    thread.id === grant.thread &&
    entry &&
    candidates(thread, entry).find((v) => v.id === grant.offer.id)
  if (!set) throw Error('原消息或交付版本已变更，不能发送。请重新申请。')
  return snapshot(set)
}
export async function reviewSet(thread: Thread | undefined, grant: FileGrant) {
  const set = currentSet(thread, grant)
  const { size, count, kind } = describe(set.files)
  if (
    grant.offer.size !== size ||
    grant.offer.count !== count ||
    grant.offer.kind !== kind ||
    grant.revision !== (await revision(set))
  )
    throw Error('这份文件与申请时的版本不同，请拒绝旧申请后重新同步。')
  return set
}

// Text references are shared. Avoid re-encoding unchanged files for every
// streaming answer. Approval independently revalidates the full revision.
const versions = new WeakMap<
  FileSet,
  {
    set: FileSet
    info: ReturnType<typeof describe>
    version: Promise<string>
  }
>()
type Candidate = Pick<FileGrant, 'entry' | 'revision'> & Omit<FileOffer, 'ticket' | 'until'>
export async function eligibleSets(thread: Thread, packet: Snapshot) {
  const rows: Candidate[] = []
  const source = new Map(thread.entries.map((entry) => [entry.id, entry]))
  for (const item of [...packet.items].reverse()) {
    const entry = source.get(item.id)
    if (!entry || item.role !== 'assistant' || item.state !== 'done') continue
    for (const raw of candidates(thread, entry).slice(-MAX_OFFERS)) {
      try {
        let cached = versions.get(raw)
        if (!cached || !identical(cached.set, raw)) {
          const set = snapshot(raw)
          cached = { set, info: describe(set.files), version: revision(set) }
          versions.set(raw, cached)
        }
        rows.push({ entry: item.id, id: raw.id, ...cached.info, revision: await cached.version })
      } catch {
        // An old or unsupported output must not block the rest of the chat.
        versions.delete(raw)
      }
      if (rows.length >= 64) return rows
    }
  }
  return rows
}

// Publish references only for entries actually included in this page. Keep
// a single ticket per version and link while the owner is already reviewing it.
export function advertise(
  packet: Snapshot,
  target: string,
  rows: Candidate[],
  grants: FileGrant[],
  pending: FileGrant[],
) {
  const now = Date.now()
  const remaining = grants.filter((g) => g.offer.until > now)
  const current: FileGrant[] = []
  let space = 178000 - JSON.stringify(packet).length
  for (const { entry, revision, ...summary } of rows) {
    const item = packet.items.find((m) => m.id === entry)
    if (!item) continue
    const same = (g: FileGrant) =>
      g.target === target &&
      g.thread === packet.thread &&
      g.created === packet.created &&
      g.entry === entry &&
      g.offer.id === summary.id
    const held = pending.find(same)
    if (held && (held.revision !== revision || held.offer.until <= now)) continue
    const match = remaining.findIndex(same)
    const prior = match >= 0 ? remaining.splice(match, 1)[0] : undefined
    const offer =
      held?.offer ??
      (prior?.revision === revision && prior.offer.until > now + 60000
        ? prior.offer
        : { ...summary, ticket: crypto.randomUUID(), until: now + OFFER_MS })
    const length = JSON.stringify(offer).length + 24
    if (length > space) break
    space -= length
    ;(item.sharedFiles ??= []).push(offer)
    if (!held)
      current.push({ thread: packet.thread, entry, offer, revision, target, created: packet.created })
  }
  return [...current, ...remaining].slice(0, 720)
}
