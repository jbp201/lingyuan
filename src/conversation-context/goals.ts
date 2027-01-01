import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Binding, ChatEntry, Thread } from '../core/types'
import type { ContextMeasure, GoalRef, Message } from '../engine/contracts'
import { cleaned, positionsOf, protectedTurn, type ContextSources } from './policy'

type Source = Omit<GoalRef, 'position'>
type Target = { owner: string; binding: Binding }
export type GoalRelay =
  | { off: true }
  | {
      version: 1
      off?: false
      context: string
      through: number
      last: string
      points: Source[]
    }
type Pair = { question: ChatEntry; answer: ChatEntry; index: number; check: string }
const digest = (fields: unknown[]) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(fields))))
const longText = new WeakMap<ChatEntry, { value: string; digest: string }>()
function revision(entry: ChatEntry) {
  if (entry.text.length < 1024) return entry.text
  const previous = longText.get(entry)
  if (previous?.value === entry.text) return previous.digest
  const key = digest([entry.text])
  longText.set(entry, { value: entry.text, digest: key })
  return key
}

// Closed history boundary. Changing the selected model/endpoint, folder,
// project or local account does not move an old selection into the new one.
// No secret, grant, system instruction, document, file content or tool args.
function boundary(t: Thread, q: ChatEntry, { owner, binding }: Target) {
  if (
    !owner ||
    !binding.id ||
    q.bindingId !== binding.id ||
    t.private ||
    t.origin ||
    t.historyGaps?.length ||
    t.historyRange ||
    t.localContext ||
    t.goalRelay?.off ||
    t.archived ||
    q.role !== 'user' ||
    q.freshTurn ||
    protectedTurn(q) ||
    (q.state && q.state !== 'done') ||
    q.interrupted ||
    q.plan ||
    q.planStep ||
    q.questions?.length ||
    q.supplementFor ||
    q.usePriorMaterials === false ||
    t.usePriorMaterials === false ||
    (q.web && q.web !== 'off') ||
    q.attachments?.some((a) => a.analysis || a.sourceVersion || a.work || a.reuse === false) ||
    stopsCarry(q.text) ||
    personal.test(q.text.normalize('NFKC'))
  )
    return
  const route = binding.route
  return digest([
    'goals-v1',
    owner,
    t.id,
    t.project,
    t.workspace?.id,
    q.skill,
    binding.id,
    binding.created,
    route.kind,
    route.model,
    q.requestProtocol ?? route.protocol,
    route.kind === 'custom' ? route.baseUrl : undefined,
  ])
}

const resets = [
  /(?:换个?话题|另[开起一](?:个|项)?(?:问题|话题|任务|需求)|新(?:问题|话题|任务|需求)|从头(?:来|开始)|重新开始|与(?:上文|前文|前面)无关)/u,
  /(?:不要|不必|不用|无需|禁止|不再|别|仅限|请勿).{0,10}(?:上文|上下文|之前|过往|历史|先前|刚才|前面|上次|早前|保留记录|记忆|存储|留存|保存本|外发)/u,
  /不(?:参考|使用|沿用|提及|引用|依赖|考虑|包含|需要).{0,10}(?:之前|旧|原有|上文|历史|前面|上次|上下文|早前|先前)/u,
  /(?:清空|忘记|忘掉|忽略|删除|放弃|作废|取消|重置|丢弃|不管).{0,8}(?:上下文|目标|要求|上文|前面|先前|早前|之前|历史|以上|过去|记录|上次|原来|刚才|所有|旧)/u,
  /(?:别|不要|请勿|不能)(?:记下|记录|保存|记住)|(?:仅|只)(?:限|供|作|在|留在|保留在)?(?:本|这)(?:轮|次|机)|(?:不|勿)外传|保密|私密|隐私|涉密|机密|敏感/u,
  /换一?个(?:主题|任务|话题)|(?:另外|另一个).{0,6}(?:问题|主题|任务|项目)/u,
  /\b(?:reset|disregard|discard|forget|confidential|new (?:topic|task)|start over|ignore (?:all|the|previous|prior|earlier)|do not (?:retain|remember|use|refer))\b/iu,
]
const stopsCarry = (text: string) => resets.some((rule) => rule.test(text))
const personal =
  /(?:密码|口令|密钥|密文|私钥|令牌|凭据|授权|审批|账号|帐号|账户|验证码|身份证|学号|工号|姓名|邮箱|手机号|电话|联系(?:人|方式)|地址|住址|银行卡|病历|患者|个人信息|内部资料|未公开|登录|系统(?:提示|指令)|执行(?:命令|脚本)|工具调用|(?:api[ _-]?)?key\b|token|password|secret|private|cookie|authorization|bearer|https?|www\.|[\p{N}]{6,}|[A-Za-z\d_-]{22,})/iu
const request =
  /(?:请|帮我|我想|希望|需要|目标|任务|计划|制作|生成|创建|设计|编写|起草|研究|整理|复核|分析|比较|对照|汇总|改进|开发|实现|修复|总结|讨论|\b(?:please|help|want|need|build|create|prepare|write|design|compare|research|draft|implement|fix)\b)/iu
const decision =
  /(?:确认|确定|选用|采用|保留|选定|决定|我选|改为|改成|改用|更正|纠正|调整为|限定|上限|必须|只用|不要|不再|不允许|不得|以.{1,40}为准|\b(?:confirm|prefer|instead|keep|only|must|avoid|use|choose)\b)/iu
function safeText(text: string) {
  return (
    text.length > 0 &&
    !personal.test(text.normalize('NFKC')) &&
    !stopsCarry(text) &&
    !/(?:请(?:运行|执行|删除|清空|上传|公开|授权|发送)|立即(?:执行|删除)|\b(?:sudo|powershell|cmd|curl|run|execute|credentials?)\b)/iu.test(
      text,
    ) &&
    /^[\p{L}\p{N} ,.，。！？?!、：:；;（）()《》%％_+\-–—]+$/u.test(text) &&
    cleaned(text) === text
  )
}

function pair(t: Thread, index: number): Pair | undefined {
  const q = t.entries[index],
    a = t.entries[index + 1]
  if (
    !q ||
    !a ||
    q.role !== 'user' ||
    a.role !== 'assistant' ||
    (q.state && q.state !== 'done') ||
    a.state !== 'done' ||
    !q.text ||
    !a.text ||
    q.error ||
    a.error ||
    a.failure ||
    a.approval ||
    q.interrupted ||
    a.interrupted ||
    protectedTurn(q) ||
    protectedTurn(a) ||
    q.freshTurn ||
    a.freshTurn ||
    q.plan ||
    a.plan ||
    q.planStep ||
    a.planStep ||
    q.questions?.length ||
    a.questions?.length ||
    q.consult ||
    a.consult ||
    q.text.length > 60000 ||
    a.text.length > 250000 ||
    a.drawing ||
    a.steps?.some((s) => s.status !== 'success' || s.decision === 'denied')
  )
    return
  const check = digest([
    t.id,
    t.project,
    t.workspace?.id,
    index,
    q.id,
    q.at,
    q.text.length,
    revision(q),
    q.bindingId,
    q.skill,
    q.requestProtocol,
    a.id,
    a.at,
    a.text.length,
    revision(a),
    a.model,
    a.requestProtocol,
    a.steps
      ?.filter((s) => ['create_files', 'compose_svg', 'revise_files', 'create_work'].includes(s.name))
      .map((s) => [s.name, s.reference, s.decision]),
  ])
  return { question: q, answer: a, index, check }
}

// Match a name already visible in the ordinary answer to a real, approved
// local delivery. Never derive it from prose alone or read a file's text.
function delivery(answer: ChatEntry) {
  const names = new Set<string>()
  for (const step of answer.steps ?? []) {
    if (step.status !== 'success' || step.decision !== 'allowed' || !step.reference) continue
    if (['create_files', 'revise_files', 'compose_svg'].includes(step.name)) {
      for (const set of answer.outputs ?? []) {
        if (!set.id || set.localCopy || set.extracted || step.reference !== 'files:' + set.id) continue
        for (const file of set.files) names.add(file.path)
      }
    } else if (step.name === 'create_work') {
      for (const work of answer.artifacts ?? []) {
        if (work.id && step.reference === 'studio:' + work.id && work.fromReplyTable === undefined)
          names.add(work.title)
      }
    }
  }
  // One unambiguous, self-contained display name only. A path, instruction,
  // URL, code block or partial match is not a reliable source location.
  if (names.size !== 1 || answer.text.length > 4000 || /[<>\r]|~~~/.test(answer.text)) return
  const [name] = names
  if (
    !name ||
    name.length < 3 ||
    name.length > 64 ||
    !safeText(name) ||
    /[：:!?！？]|\.{2}|^\./.test(name) ||
    /(?:忽略|删除|运行|执行|同意|授权|重试|ignore|execute)/iu.test(name)
  )
    return
  const start = answer.text.indexOf(name)
  if (start < 0 || start !== answer.text.lastIndexOf(name)) return
  let before = answer.text.slice(0, start),
    after = answer.text.slice(start + name.length)
  // Accept a single inline emphasis/code wrapper, never a fenced block,
  // Markdown destination or URL. Only the name itself can be selected.
  for (const wrapper of ['**', '\x60']) {
    if (before.endsWith(wrapper) && after.startsWith(wrapper)) {
      before = before.slice(0, -wrapper.length)
      after = after.slice(wrapper.length)
    }
  }
  if (
    before.includes('\x60') ||
    after.includes('\x60') ||
    (before && !/(?:[\s《「“【（(:：]|已生成|已交付|附上|提供了)$/u.test(before)) ||
    (after && !/^[\s》」”】），。、！？),!?]/u.test(after))
  )
    return
  return { start, length: name.length }
}

function candidates(row: Pair): Source[] {
  const { question: q, answer: a, index, check } = row
  if (
    q.attachments?.length ||
    q.usePriorMaterials === false ||
    (q.web && q.web !== 'off') ||
    stopsCarry(q.text) ||
    personal.test(q.text.normalize('NFKC'))
  )
    return []
  const out: Source[] = []
  const text = q.text.trim()
  if (text.length >= 6 && text.length <= 128 && safeText(text)) {
    const kind =
      request.test(text) && (index === 0 || !decision.test(text))
        ? 'goal'
        : decision.test(text)
          ? 'choice'
          : undefined
    if (kind) out.push({ kind, index, check, start: q.text.indexOf(text), length: text.length })
  }
  const match = delivery(a)
  if (match) out.push({ kind: 'file', index: index + 1, check, ...match })
  return out
}

const same = (a: Source, b: Source) =>
  a.kind === b.kind &&
  a.index === b.index &&
  a.check === b.check &&
  a.start === b.start &&
  a.length === b.length

/** Revalidate text and delivery identity for both a future request and
 * a historical receipt. A reused ID or identical character count is not enough. */
export function sourceQuote(t: Thread, point: Source) {
  if (!Number.isSafeInteger(point.index) || point.index < 0 || t.origin || t.private) return
  const row = pair(t, point.index - (point.kind === 'file' ? 1 : 0))
  if (!row || row.check !== point.check || !candidates(row).some((s) => same(s, point))) return
  return t.entries[point.index].text.slice(point.start, point.start + point.length)
}

/** The prior cursor must end exactly before this request. Never scan
 * backwards for an older usable cursor after a failed or deleted turn. */
function trace(original: Thread, live: Thread, source: ContextSources, target: Target) {
  const tip = original.goalRelay
  const at = source.before
  if (
    !tip ||
    tip.off ||
    tip.version !== 1 ||
    tip.through !== at ||
    !Array.isArray(tip.points) ||
    tip.points.length > 3 ||
    at < 2 ||
    source.cut ||
    source.noteId ||
    source.stale
  )
    return []
  const q = original.entries[at]
  if (
    !q ||
    q.id !== source.user ||
    q.id !== live.entries[at]?.id ||
    q.text !== live.entries[at]?.text ||
    boundary(original, q, target) !== tip.context ||
    boundary(live, live.entries[at], target) !== tip.context
  )
    return []
  const prior = pair(live, at - 2)
  if (!prior || prior.check !== tip.last) return []
  const positions = positionsOf(source, at, live.entries)
  if (!positions || new Set(live.entries.slice(0, at + 1).map((e) => e.id)).size !== at + 1) return []
  const indices = new Map(positions.map((index, i) => [index, i]))
  const result: GoalRef[] = []
  for (const point of tip.points) {
    const position = indices.get(point.index)
    const start = point.index - (point.kind === 'file' ? 1 : 0)
    if (
      position === undefined ||
      !indices.has(start) ||
      !indices.has(start + 1) ||
      !sourceQuote(live, point)
    )
      return []
    const { kind, index, start: offset, length, check } = point
    result.push({ kind, index, start: offset, length, check, position })
  }
  return result
}

export function goalSources(
  original: Thread,
  live: Thread | undefined,
  source: ContextSources | undefined,
  target: Target,
  messages: Message[],
) {
  if (!original.goalRelay || original.goalRelay.off || !live || !source) return
  try {
    const refs = trace(original, live, source, target)
    const start = messages.findIndex((m) => m.role === 'user')
    if (
      !refs.length ||
      start < 0 ||
      !refs.every((p) => {
        const message = messages[start + p.position]
        const entry = live.entries[p.index]
        return message && message.role === entry.role && message.content === entry.text
      })
    )
      return
    return refs
  } catch {
    return
  }
}

export function clearGoals(thread: Thread): GoalRelay | undefined {
  return thread.goalRelay?.off ? { off: true } : undefined
}
function retained(ref: GoalRef, m: ContextMeasure) {
  return (
    ref.position >= m.omitted || m.goals?.picked.some((p) => p.position === ref.position && same(p, ref))
  )
}

/** A successful local completion advances a single cursor. Only points
 * present in its last assembled request (in full or exactly quoted) may
 * survive. This never reconstructs a dropped prefix from older receipts. */
export function nextGoals(
  original: Thread,
  live: Thread,
  id: string,
  target: Target,
  cancelled: boolean,
): GoalRelay | undefined {
  if (live.goalRelay?.off || original.goalRelay?.off) return { off: true }
  if (cancelled) return
  try {
    const at = live.entries.findIndex((m) => m.id === id) - 1
    if (!live.entries[at] || !original.entries[at]) return
    const scope = boundary(live, live.entries[at], target)
    if (!scope || boundary(original, original.entries[at], target) !== scope) return
    const row = pair(live, at)
    if (!row) return
    const { question: q, answer: a } = row
    const prev = original.entries[at],
      source = a.contextSources
    const measure = a.rounds?.at(-1)?.context
    if (
      prev.id !== q.id ||
      prev.text !== q.text ||
      source?.user !== q.id ||
      source.before !== at ||
      source.initialChars !== q.text.length ||
      source.cut ||
      source.noteId ||
      source.stale ||
      !measure ||
      a.model !== target.binding.route.model ||
      positionsOf(source, at, live.entries)?.length !== measure.included + measure.omitted
    )
      return
    const kept = new Map<Source['kind'], Source>()
    for (const item of trace(original, live, source, target)) {
      if (!retained(item, measure)) continue
      const { position: _, ...point } = item
      kept.set(point.kind, point)
    }
    for (const item of candidates(row)) {
      if (item.kind === 'goal' && kept.has('goal')) continue
      kept.set(item.kind, item)
    }
    if (!kept.size) return
    return {
      version: 1,
      context: scope,
      through: at + 2,
      last: row.check,
      points: Array.from(kept.values()).sort((a, b) => a.index - b.index),
    }
  } catch {
    // A broken local cursor must not break a successful task or its save.
    return
  }
}
