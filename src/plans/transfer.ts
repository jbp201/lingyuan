import { validId } from '../shared/lan'
import type { Thread, ChatEntry } from '../core/types'
import {
  isProduct,
  latestPlan,
  maxParts,
  stateLabels,
  summarize,
  stepMode,
  stepSources,
  stepText,
  type PlanLink,
  type PlanPart,
  type WorkPlan,
} from './state'

type Clean = (value: string) => string
export type SharedPlan = { origin: string; plan: WorkPlan }
export type StepRequest = { origin: string; step: string; revision: number; seen: number }
export const dispatchKey = (item: StepRequest) =>
  'plan/' + item.origin + '/' + item.step + '/' + item.revision

export function validStepRequest(ref: StepRequest | undefined): ref is StepRequest {
  return (
    !!ref &&
    validId(ref.origin) &&
    validId(ref.step) &&
    Number.isSafeInteger(ref.revision) &&
    Number.isSafeInteger(ref.seen)
  )
}

// The recipient never supplies the content to execute. Re-read the original
// before accepting a request so an edit, reordering or intervening run wins.
export function resolveStep(t: Thread | undefined, ref: StepRequest) {
  if (!t || t.origin || t.private || t.archived || t.updated !== ref.seen) return
  const plan = t.entries.find((m) => m.id === ref.origin)?.plan
  if (!plan || plan.updated !== ref.revision) return
  const { rows, next } = summarize(t, ref.origin, plan)
  if (!next || next.result.state !== 'todo' || next.step.id !== ref.step || next.attempts.length) return
  const index = rows.indexOf(next),
    step = next.step
  const planStep: PlanLink = {
    origin: ref.origin,
    id: step.id,
    index,
    count: rows.length,
    title: step.title,
    product: step.product,
  }
  return {
    plan,
    step,
    sources: stepSources(plan, step),
    planStep,
    mode: stepMode(step.product),
    text: stepText(plan, step, index),
  }
}

export function readStepLink(item: PlanLink | undefined, clean: Clean): PlanLink | undefined {
  if (
    !item ||
    !validId(item.origin) ||
    !validId(item.id) ||
    typeof item.title !== 'string' ||
    !isProduct(item.product) ||
    !Number.isInteger(item.index) ||
    !Number.isInteger(item.count) ||
    item.index < 0 ||
    item.index >= item.count ||
    item.count > maxParts
  )
    return
  return {
    origin: item.origin,
    id: item.id,
    index: item.index,
    count: item.count,
    title: clean(item.title.slice(0, 80)),
    product: item.product,
  }
}
export function readPlan(raw: WorkPlan | undefined, clean: Clean): WorkPlan | undefined {
  if (
    !raw ||
    typeof raw.title !== 'string' ||
    typeof raw.goal !== 'string' ||
    !Number.isSafeInteger(raw.updated) ||
    !Array.isArray(raw.steps) ||
    raw.steps.length < 1 ||
    raw.steps.length > maxParts
  )
    return
  const steps: PlanPart[] = []
  for (const s of raw.steps) {
    if (
      !s ||
      !validId(s.id) ||
      steps.some((t) => t.id === s.id) ||
      !isProduct(s.product) ||
      typeof s.title !== 'string' ||
      typeof s.task !== 'string' ||
      typeof s.check !== 'string'
    )
      return
    const step: PlanPart = {
      id: s.id,
      product: s.product,
      title: clean(s.title.slice(0, 80)),
      task: clean(s.task.slice(0, 1200)),
      check: clean(s.check.slice(0, 260)),
    }
    if (s.mark === 'manual' || s.mark === 'skipped') step.mark = s.mark
    if (s.pauseAfter === true) step.pauseAfter = true
    if (
      typeof s.sourceCount === 'number' &&
      Number.isInteger(s.sourceCount) &&
      s.sourceCount > 0 &&
      s.sourceCount <= 10
    )
      step.sourceCount = s.sourceCount
    if (s.result && typeof s.result.state === 'string' && Object.hasOwn(stateLabels, s.result.state)) {
      step.result = {
        state: s.result.state,
        note: typeof s.result.note === 'string' ? clean(s.result.note.slice(0, 260)) : undefined,
        message: validId(s.result.message) ? s.result.message : undefined,
      }
    }
    steps.push(step)
  }
  return {
    title: clean(raw.title.slice(0, 100)),
    goal: clean(raw.goal.slice(0, 450)),
    steps,
    updated: raw.updated,
    createdBy: raw.createdBy === 'assistant' ? 'assistant' : 'user',
  }
}

export function projectPlan(t: Thread, origin: string, plan: WorkPlan, clean: Clean) {
  const rows = summarize(t, origin, plan).rows
  return readPlan(
    {
      ...plan,
      steps: rows.map((r) => ({
        ...r.step,
        result: r.result,
        sourceCount: stepSources(plan, r.step).length || r.step.sourceCount,
      })),
    },
    clean,
  )
}

export function missingPlan(t: Thread, recent: ChatEntry[], clean: Clean): SharedPlan | undefined {
  const open = latestPlan(t)
  const source = open?.origin || t.entries.findLast((m) => m.plan)?.id
  if (!source || recent.some((m) => m.id === source && m.plan)) return
  const card = open?.plan || t.entries.find((m) => m.id === source)?.plan
  if (!card) return
  const plan = projectPlan(t, source, card, clean)
  if (plan && JSON.stringify(plan).length < 33000) return { origin: source, plan }
}
export function readSharedPlan(data: SharedPlan | undefined, clean: Clean): SharedPlan | undefined {
  if (!data || !validId(data.origin)) return
  const plan = readPlan(data.plan, clean)
  if (plan) return { origin: data.origin, plan }
}
export function remapStep(ref: PlanLink | undefined, ids: Map<string, string>) {
  const origin = ref && ids.get(ref.origin)
  return origin && ref ? { ...ref, origin } : undefined
}
export function copyPlan(plan: WorkPlan | undefined, ids: Map<string, string>) {
  if (!plan) return
  return {
    ...plan,
    steps: plan.steps.map((step) => {
      if (step.mark) return { ...step, result: undefined }
      const message = step.result?.message && ids.get(step.result.message)
      const result = step.result && {
        ...step.result,
        message,
        ...(['completed', 'recorded'].includes(step.result.state)
          ? { state: 'recorded' as const, note: '原记录标为已完成。请在原设备核对实际成果与回执。' }
          : {}),
        ...(['running', 'approval', 'question'].includes(step.result.state)
          ? { state: 'paused' as const, note: '原设备仍在处理这一步，请先核对。' }
          : {}),
      }
      return { ...step, result }
    }),
  }
}
