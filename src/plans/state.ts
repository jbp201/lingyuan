import type { ChatEntry, Thread } from '../core/types'
import type { Mode } from '../engine'
import type { LocalText } from '../materials/text'

export const products = {
  answer: '文字答复',
  inspect: '只读分析',
  document: 'Word 文稿',
  sheet: 'Excel 工作簿',
  slides: '演示文稿',
  note: '资料笔记',
  schedule: '日程待办',
  bibliography: '检索题录',
  board: '图解白板',
  scene: '三维场景',
  study: '学习卡组',
  code: '修改代码',
  run: '运行项目',
} as const
export type Product = keyof typeof products
export const maxParts = 10
export const isProduct = (value: unknown): value is Product =>
  typeof value === 'string' && Object.hasOwn(products, value)
export const codeProduct = (kind: Product) => kind === 'code' || kind === 'run'
export const officeProduct = (kind: Product) => kind === 'document' || kind === 'sheet' || kind === 'slides'
export const operations: Record<Exclude<Product, 'answer' | 'inspect'>, string> = {
  document: 'create_work',
  sheet: 'create_work',
  slides: 'create_work',
  note: 'save_note',
  schedule: 'plan_tasks',
  bibliography: 'find_papers',
  board: 'create_board',
  scene: 'create_scene',
  study: 'create_study_cards',
  code: 'edit_files',
  run: 'run_project',
}
export const stepMode = (product: Product): Mode =>
  product === 'answer' ? 'chat' : product === 'inspect' ? 'plan' : 'execute'
export type PlanState =
  | 'todo'
  | 'running'
  | 'question'
  | 'approval'
  | 'review'
  | 'completed'
  | 'manual'
  | 'skipped'
  | 'paused'
  | 'recorded'
export const stateLabels: Record<PlanState, string> = {
  todo: '待开始',
  running: '正在执行',
  question: '待回答',
  approval: '待审批',
  review: '待核对',
  completed: '已完成',
  recorded: '先前完成',
  manual: '手动完成',
  skipped: '已跳过',
  paused: '已暂停',
}
export interface StepResult {
  state: PlanState
  note?: string
  message?: string
}
export interface PlanPart {
  id: string
  title: string
  task: string
  product: Product
  check: string
  /** Undefined follows the conversation. An empty role explicitly uses no skill. */
  role?: string
  binding?: string
  pauseAfter?: boolean
  /** Undefined includes future additions. An explicit list selects exactly these texts. */
  sourceIds?: string[]
  /** Shared plans can announce a dependency without exposing a filename or content. */
  sourceCount?: number
  mark?: 'manual' | 'skipped'
  result?: StepResult
}
export type PlanLink = {
  origin: string
  id: string
  index: number
  count: number
  title: string
  product: Product
}
export type WorkPlan = {
  title: string
  goal: string
  updated: number
  steps: PlanPart[]
  materials?: LocalText[]
  createdBy: 'assistant' | 'user'
}
export function stepSources(plan: WorkPlan, step: PlanPart) {
  return (plan.materials ?? []).filter((item) => !step.sourceIds || step.sourceIds.includes(item.id))
}
export function missingSources(plan: WorkPlan, step: PlanPart) {
  return (step.sourceCount ?? 0) > 0 && stepSources(plan, step).length === 0
}
export function selectedTexts(entries: ChatEntry[], link?: PlanLink) {
  if (!link) return []
  const plan = entries.find((e) => e.id === link.origin)?.plan
  const step = plan?.steps.find((s) => s.id === link.id)
  return plan && step ? stepSources(plan, step) : []
}
export type PlanRow = { step: PlanPart; result: StepResult; attempts: ChatEntry[] }
export type PlanSummary = {
  rows: PlanRow[]
  next?: PlanRow
  finished: number
  skipped: number
  total: number
}

export const completedPart = (state: PlanState) =>
  state === 'completed' || state === 'recorded' || state === 'manual'
export const settledPart = (state: PlanState) => completedPart(state) || state === 'skipped'
export function assess(step: PlanPart, entry?: ChatEntry): StepResult {
  if (entry?.state === 'running') return { state: 'running', message: entry.id }
  if (entry?.state === 'review')
    return {
      state:
        entry.questions?.at(-1)?.answer === undefined && entry.questions?.length && !entry.approval
          ? 'question'
          : 'approval',
      message: entry.id,
    }
  if (step.mark) return { state: step.mark, message: entry?.id }
  if (step.result?.state === 'recorded' && (!entry || entry.id === step.result.message)) return step.result
  if (!entry) return step.result || { state: 'todo' }
  const message = entry.id
  if (entry.state !== 'done')
    return { state: 'paused', message, note: entry.error || '这一步没有执行完。请先查看上一次结果。' }
  const calls = entry.steps || []
  const denied = calls.find((s) => s.status === 'denied' || s.status === 'cancelled')
  if (denied) return { state: 'review', message, note: '有操作未获批准或被取消。请检查实际结果。' }
  if (step.product === 'inspect' || step.product === 'answer') {
    if (calls.some((s) => s.status === 'error'))
      return { state: 'review', message, note: '有只读工具返回错误，结论需要复核。' }
    return entry.text.trim()
      ? { state: 'completed', message }
      : { state: 'review', message, note: '没有收到答复正文。' }
  }
  const expected = operations[step.product]
  const action = calls.find(
    (s) =>
      s.name === expected &&
      s.status === 'success' &&
      s.decision === 'allowed' &&
      (!officeProduct(step.product) ||
        entry.artifacts?.some((a) => a.kind === step.product && s.reference === 'studio:' + a.id)),
  )
  if (!action)
    return {
      state: 'review',
      message,
      note: '未收到「' + products[step.product] + '」的成功回执。请查看实际结果。',
    }
  return { state: 'completed', message, note: action.summary }
}

const runIndex = new WeakMap<Thread, Map<string, ChatEntry[]>>()
function indexFor(t: Thread) {
  const cached = runIndex.get(t)
  if (cached) return cached
  const runs = new Map<string, ChatEntry[]>()
  if (!t.origin)
    for (const e of t.entries) {
      if (e.role !== 'assistant' || !e.planStep) continue
      const key = e.planStep.origin + '/' + e.planStep.id
      const group = runs.get(key) || []
      group.push(e)
      runs.set(key, group)
    }
  runIndex.set(t, runs)
  return runs
}
export function summarize(t: Thread, origin: string, plan: WorkPlan): PlanSummary {
  const runs = indexFor(t)
  const rows = plan.steps.map((step) => {
    const attempts = runs.get(origin + '/' + step.id) ?? []
    const result = t.origin ? (step.result ?? { state: 'todo' as const }) : assess(step, attempts.at(-1))
    return { step, attempts, result }
  })
  const finished = rows.filter((r) => completedPart(r.result.state)).length
  const skipped = rows.filter((r) => r.result.state === 'skipped').length
  return {
    rows,
    finished,
    skipped,
    total: rows.length,
    next: rows.find((r) => !settledPart(r.result.state)),
  }
}
export function latestPlan(t: Thread) {
  if (t.origin && t.sharedPlan) {
    const { origin, plan } = t.sharedPlan
    const summary = summarize(t, origin, plan)
    if (summary.next) return { origin, plan, summary }
  }
  for (let i = t.entries.length - 1; i >= 0; i--) {
    const item = t.entries[i]
    if (!item.plan) continue
    const summary = summarize(t, item.id, item.plan)
    if (summary.next) return { plan: item.plan, origin: item.id, summary }
  }
}

export function emptyPart(): PlanPart {
  return { id: crypto.randomUUID(), title: '', task: '', product: 'answer', check: '' }
}
export function roughPlan(title: string, text = '', source: 'user' | 'assistant' = 'user'): WorkPlan {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  const numbered = lines
    .filter((line) => /^(?:[-*+]\s+|\d{1,2}[.)、．]\s*|#{1,4}\s+)/.test(line))
    .slice(0, maxParts)
  const all = numbered.length >= 2 ? numbered : text.trim() ? [text] : []
  const steps = all.map((raw) => {
    const task = raw
      .trim()
      .replace(/^(?:[-*+]\s+|\d{1,2}[.)、．]\s*|#{1,4}\s+)/, '')
      .replace(/\*\*/g, '')
      .trim()
      .slice(0, 1200)
    return { ...emptyPart(), title: task.split(/[\n：。]/)[0].slice(0, 60), task }
  })
  return {
    title: title.slice(0, 100),
    goal: '',
    updated: Date.now(),
    steps: steps.length ? steps : [emptyPart()],
    createdBy: source,
  }
}
export const planBody = (plan: WorkPlan) =>
  [
    '# ' + plan.title,
    plan.goal,
    ...plan.steps.map((s, i) =>
      [
        '## ' + (i + 1) + '. ' + s.title + ' · ' + products[s.product],
        s.task,
        s.check ? '核对要求　' + s.check : '',
        s.pauseAfter ? '本步完成后暂停，等待核对。' : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')

export function stepText(plan: WorkPlan, step: PlanPart, index: number) {
  const mode = step.product
  return [
    '计划《' + plan.title + '》　' + (index + 1) + ' / ' + plan.steps.length,
    plan.goal && '总目标　' + plan.goal,
    '本步　' + step.title,
    step.task,
    '本步交付　' +
      products[mode] +
      (mode === 'answer' || mode === 'inspect'
        ? '，以文字结果为准。'
        : '，请使用 ' + operations[mode] + ' 工具并核实结果。'),
    step.check && '请核对　' + step.check,
  ]
    .filter(Boolean)
    .join('\n\n')
}
