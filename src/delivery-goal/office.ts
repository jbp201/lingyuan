import type { Artifact } from '../core/types'
import type { Tool, ToolArgs, ToolContext } from '../engine/contracts'
import { progressRecord } from '../task-progress/model'
import type { Evidence } from './model'

export const officeKinds = ['document', 'sheet', 'slides', 'pdf'] as const
export type OfficeKind = (typeof officeKinds)[number]
export const formatName: Record<OfficeKind, string> = {
  document: 'Word',
  sheet: 'Excel',
  slides: 'PPT',
  pdf: 'PDF',
}
const format = (value: unknown): value is OfficeKind => officeKinds.some((kind) => kind === value)

/** A bundle has no extra routes or permissions. The first format stays a
 * regular target for existing Office and context checks. PDF comes last. */
export function validBundle(value: unknown, target: unknown): value is OfficeKind[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > officeKinds.length) return false
  const ordered = officeKinds.filter((kind) => value.includes(kind))
  return (
    ordered.length === value.length &&
    ordered[0] === target &&
    ordered.every((kind, index) => value[index] === kind)
  )
}

export const namesOf = (kinds: readonly OfficeKind[]) => kinds.map((k) => formatName[k]).join('、')
const instructions: Record<OfficeKind, string> = {
  document: 'Word（document）用 Markdown 写完整文稿，# 题名、## 分节。',
  sheet:
    'Excel（sheet）首行列名，明细从第 2 行起，用 TSV、CSV 或 Markdown 表格。保留前导零和空值。公式先核对实际列字母，不得自引用。',
  slides:
    'PPT（slides）每页用 ## 标题开头，先写可见正文，数据表另起一段。讲稿放页末，以 > 讲者备注：开头。按要求传 page_count，含封面。',
  pdf: 'PDF（pdf）用 Markdown 提供完整的排印正文。',
}

export function officeObjective(kinds: readonly OfficeKind[], limit: number) {
  return [
    '本次交付清单为' +
      namesOf(kinds) +
      '，每种各一份。按同一批材料分别调用 create_work，kind 使用括号内参数。可在同一轮提交不同格式。',
    ...kinds.map((k) => instructions[k]),
    '只创建选中的本机新作品。保持名称、数字、单位和来源一致，不编造缺失信息。缺少必要材料先用 ask_user 一次问清。',
    '模型请求总上限 ' +
      limit +
      ' 次，至少留最后一次作答。先交齐再总结。按实际成功回执逐项汇报，未取得回执就说明缺项。禁止重复创建、重试已拒绝的操作或用文字回答冒充文件。',
  ].join('\n')
}

/** Only this answer's approved write plus its exact local artifact is proof.
 * Tool arguments alone, model prose, conversions from an answer table and
 * unconfirmed writes after an interruption do not establish delivery. */
export function officeProgress(selected: readonly OfficeKind[], evidence: Evidence) {
  const results = new Map<OfficeKind, Artifact>()
  const waiting = new Map<OfficeKind, 'pending' | 'running' | 'denied' | 'error' | 'cancelled'>()
  const uncertain = new Set<OfficeKind>()
  const local = (evidence.artifacts ?? []).filter((a) => a.fromReplyTable === undefined)
  const claimed = new Set<string>()
  const calls = new Set<string>()
  let conflict = !!evidence.outputs?.length
  for (const step of evidence.steps ?? []) {
    if (step.name !== 'create_work') continue
    const kind = step.args?.kind
    if (!format(kind) || !selected.includes(kind)) {
      if (step.status === 'success' || step.reference) conflict = true
      continue
    }
    if (step.status !== 'success') {
      waiting.set(kind, step.status)
      if (step.reference || step.interrupted === 'running') uncertain.add(kind)
      continue
    }
    const id =
      typeof step.reference === 'string' && step.reference.startsWith('studio:')
        ? step.reference.slice(7)
        : ''
    const found = local.filter((item) => item.id === id)
    if (
      step.risk !== 'write' ||
      step.decision !== 'allowed' ||
      step.interrupted ||
      step.fromText ||
      !step.id ||
      calls.has(step.id) ||
      !/^[A-Za-z0-9_-]{1,160}$/u.test(id) ||
      claimed.has(id) ||
      found.length !== 1 ||
      found[0].kind !== kind ||
      results.has(kind)
    ) {
      uncertain.add(kind)
      conflict = true
      continue
    }
    calls.add(step.id)
    claimed.add(id)
    results.set(kind, found[0])
  }
  // The artifact callback fires before the final tool event. A running
  // item is still provisional even when its work card is already visible.
  for (const item of local) {
    if (claimed.has(item.id)) continue
    if (format(item.kind) && selected.includes(item.kind)) {
      if (waiting.get(item.kind) === 'running') continue
      uncertain.add(item.kind)
    }
    conflict = true
  }
  conflict ||= uncertain.size > 0
  const missing = selected.filter((kind) => !results.has(kind))
  return { results, waiting, uncertain, missing, conflict, done: !conflict && missing.length === 0 }
}

// A correction is a single, bounded reminder, never a way to answer
// questions on the user's behalf. Limit the prompt to fixed format names.
function needsInput(answer: string) {
  const closing = answer.slice(-600)
  return (
    !answer.trim() ||
    /[?？]|不一致|抱歉|需要更多|信息不足|尚无依据|没有收到/u.test(closing) ||
    /无法|不能|拒绝|未授权|中止|终止|暂停|取消|失败|出错|报错|异常|冲突|权限不足|未获许可|受阻|等待|尚缺材料|缺少(?:数据|材料|信息|依据)/u.test(
      answer,
    ) ||
    /(?:还需|需要|请|待|希望)(?:你|您|用户)?(?:再次|先|再|进一步)?(?:提供|上传|补充|给出|告知|确认|选择|授权|核实|说明|明确|决定|发来)|(?:提供|确认|补充|同意|授权)(?:以|之)?后/u.test(
      answer,
    ) ||
    /\b(?:unable|cannot|can['’]t|failed|error|declined|refused|cancelled|please (?:confirm|provide|upload|choose)|need (?:more|your|you to)|missing data|waiting for)\b/iu.test(
      answer,
    )
  )
}

export function officePaused(evidence: Evidence) {
  return !!(
    evidence.interrupted ||
    evidence.approval ||
    evidence.origin ||
    evidence.sentBy ||
    evidence.contextForeign ||
    evidence.questions?.length ||
    (evidence.state !== undefined && evidence.state !== 'running')
  )
}

export function officeCorrection(selected: readonly OfficeKind[], evidence: Evidence, reply?: string) {
  const { missing, conflict } = officeProgress(selected, evidence)
  const steps = evidence.steps ?? []
  const progress = progressRecord(steps)
  if (
    !missing.length ||
    conflict ||
    officePaused(evidence) ||
    (reply !== undefined && needsInput(reply)) ||
    evidence.artifacts?.some((a) => a.fromReplyTable !== undefined) ||
    steps.some(
      (s) =>
        s.status !== 'success' ||
        s.interrupted ||
        s.decision === 'denied' ||
        s.name === 'ask_user' ||
        (s.risk !== 'read' && s.name !== 'create_work'),
    ) ||
    progress?.list?.some((item) => item.status === 'blocked') ||
    progress?.summary.includes('受阻')
  )
    return
  return (
    '本轮交付清单仍缺 ' +
    namesOf(missing) +
    '。只调用 create_work 补齐以下 kind，每种各一份，可同轮提交。' +
    JSON.stringify(missing) +
    '。后续以最新成功回执为准，已生成的不得重做。若材料不足或不能继续，请说明缺项。'
  )
}

export function officeShortfall(selected: readonly OfficeKind[], evidence: Evidence) {
  const { missing, conflict, done } = officeProgress(selected, evidence)
  if (done) return
  const gap = missing.length ? '本轮仍缺 ' + namesOf(missing) + ' 的完整交付回执。' : ''
  if (conflict) return gap + '部分记录无法对应，请先核对这条回复里的作品。'
  const failed = evidence.steps?.find((s) => s.name === 'create_work' && s.status === 'error')
  if (failed) {
    const kind = failed.args?.kind
    if (format(kind) && !selected.includes(kind)) return gap + '清单外的格式已被阻止。'
    return gap + '有文件未通过检查或生成失败，请查看操作记录。'
  }
  return (
    gap +
    (missing.length === selected.length ? '仅有文字答复不能确认已生成文件。' : '已生成的作品仍可打开。')
  )
}

type Ticket = { token: object; call: string; run: string; value: unknown }

/** Keep the original approval, preparation and write path. Reserve before
 * awaiting preparation, then seal before executing, even if the operation
 * fails after an effect. A repeated call can never start a second write. */
export function scopedWorks(
  tool: Tool,
  selected: readonly OfficeKind[],
  remaining?: () => readonly string[] | undefined,
  feedback?: (kind: OfficeKind, ctx: ToolContext, reference?: string) => Promise<string | undefined>,
): Tool {
  const fields = (tool.parameters.properties ?? {}) as Record<string, Record<string, unknown>>
  const original = fields.kind?.enum
  const kinds = selected.filter((k) => !Array.isArray(original) || original.includes(k))
  const claimed = new Map<OfficeKind, object | null>()
  function allowed(args: ToolArgs, context: ToolContext) {
    context.signal.throwIfAborted()
    const kind = args.kind
    if (context.mode !== 'execute' || !format(kind) || !kinds.includes(kind))
      throw Error('只能创建交付清单中选定的办公文件。')
    const rest = remaining?.()
    if (rest && !rest.includes(kind))
      throw Error('本轮不能重复或继续创建' + formatName[kind] + '。请核对已有回执。')
    return kind
  }
  return {
    ...tool,
    description: '仅创建' + namesOf(kinds) + '，每种一份。已交付的格式不可重做。' + tool.description,
    parameters: {
      ...tool.parameters,
      properties: { ...fields, kind: { ...fields.kind, enum: kinds } },
    },
    async prepare(args, ctx) {
      const kind = allowed(args, ctx)
      if (claimed.has(kind)) throw Error(formatName[kind] + ' 已提交过，请核对已有回执，不要重复创建。')
      if (!tool.prepare || tool.risk !== 'write') throw Error('当前无法核对办公文件的生成要求。')
      const token = {}
      claimed.set(kind, token)
      try {
        const preview = await tool.prepare(args, ctx)
        return {
          ...preview,
          prepared: { token, call: ctx.callId, run: ctx.runId, value: preview.prepared } satisfies Ticket,
          dispose: () => {
            claimed.set(kind, null)
            return preview.dispose?.()
          },
        }
      } catch (error) {
        // No approval or write was attempted. The ordinary model loop may
        // still correct invalid content, but no goal reminder will be added.
        claimed.delete(kind)
        throw error
      }
    },
    async execute(args, ctx) {
      const kind = allowed(args, ctx)
      const ticket = ctx.prepared as Ticket | undefined
      if (
        !ticket?.token ||
        claimed.get(kind) !== ticket.token ||
        ctx.callId !== ticket.call ||
        ctx.runId !== ticket.run
      )
        throw Error('这次生成与已核对的格式不一致或已执行。请查看原回执。')
      claimed.set(kind, null)
      const result = await tool.execute(args, { ...ctx, prepared: ticket.value })
      if (!feedback || typeof result === 'string' || result.ok === false) return result
      const note = await feedback(kind, ctx, result.reference)
      return note ? { ...result, text: result.text + '\n' + note } : result
    },
  }
}
