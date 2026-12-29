import { create } from 'zustand'
import {
  data,
  id,
  openThread,
  patchThread,
  replaceThread,
  saveLocal,
  scope,
  threadById,
  toast,
  update,
  safeError,
  warn,
} from '../core/app'
import { busy, notifyThread, submit } from '../core/runner'
import { currentActor } from './actors'
import { useCode } from '../core/workspace'
import { settledPart } from './state'
import type { Thread } from '../core/types'
import {
  isProduct,
  codeProduct,
  maxParts,
  missingSources,
  stepText,
  stepMode,
  summarize,
  type WorkPlan,
  type PlanPart,
} from './state'

type RunningPlan = { origin: string; token: string; step: string; pause: boolean; all: boolean }
type PlanJobs = { active: Record<string, RunningPlan>; messages: Record<string, string> }
export const usePlanJobs = create<PlanJobs>(() => ({ active: {}, messages: {} }))
const jobs = usePlanJobs.getState
const set = usePlanJobs.setState
const clear = () => set({ active: {}, messages: {} })
addEventListener('lingyuan:scope-leave', clear)
addEventListener('lingyuan:sign-out', clear)

function current(threadId: string, origin: string) {
  const thread = threadById(threadId)
  const plan = thread?.entries.find((e) => e.id === origin)?.plan
  if (!thread || thread.origin || !plan) throw Error('原计划已移除或不在当前设备。')
  return { thread, plan }
}
function editable(t: Thread) {
  if (t.origin) throw Error('请在原设备修改计划。')
  if (busy(t) || jobs().active[t.id]) throw Error('请等待当前步骤结束。')
}

function clean(plan: WorkPlan) {
  if (!plan.title.trim() || plan.title.length > 100) throw Error('请填写 100 字以内的计划标题。')
  if (plan.goal.length > 450) throw Error('总目标最多 450 个字符。')
  if (!plan.steps.length || plan.steps.length > maxParts)
    throw Error('一个计划需要 1 至 ' + maxParts + ' 步。')
  return {
    ...plan,
    title: plan.title.trim(),
    goal: plan.goal.trim(),
    updated: Math.max(plan.updated + 1, Date.now()),
    steps: plan.steps.map((s, i) => {
      if (!s.title.trim() || !s.task.trim() || !isProduct(s.product))
        throw Error('请补全第 ' + (i + 1) + ' 步的标题、任务和交付类型。')
      if (s.title.length > 80 || s.task.length > 1200 || s.check.length > 260)
        throw Error('第 ' + (i + 1) + ' 步过长，请精简要求。')
      return { ...s, title: s.title.trim(), task: s.task.trim(), check: s.check.trim() }
    }),
  }
}

export function addPlan(value: WorkPlan, project?: string, local = data().privateByDefault) {
  const plan = clean(value)
  const now = Date.now()
  const thread: Thread = {
    id: id(),
    title: plan.title,
    project,
    created: now,
    updated: now,
    private: local,
    mode: 'chat',
    entries: [{ id: id(), role: 'user', text: plan.goal || plan.title, at: now, plan }],
  }
  replaceThread(thread)
  openThread(thread.id)
  notifyThread(thread.id, true)
  void saveLocal().catch(warn)
}

export function freshPlan(plan: WorkPlan): WorkPlan {
  return {
    title: plan.title,
    goal: plan.goal,
    updated: Date.now(),
    createdBy: 'user',
    steps: plan.steps.map(({ title, task, product, check, role, binding, pauseAfter }) => ({
      title,
      task,
      product,
      check,
      role,
      binding,
      pauseAfter,
      id: id(),
    })),
  }
}

export function storeTemplate(value: WorkPlan, name: string) {
  const plan = clean(freshPlan({ ...value, title: name }))
  const existing = data().planTemplates ?? []
  if (existing.some((item) => item.title === plan.title)) throw Error('同名模板已存在，请换个名字。')
  update({ planTemplates: [{ ...plan, id: id() }, ...existing] })
  void saveLocal().catch(warn)
  toast('已保存模板「' + plan.title + '」')
}

export function removeTemplate(key: string) {
  update((s) => ({ planTemplates: s.planTemplates?.filter((item) => item.id !== key) }))
  void saveLocal().catch(warn)
}

export function putPlan(tid: string, origin: string, next: WorkPlan, previous?: number) {
  const t = threadById(tid)
  if (!t) throw Error('请重新打开原对话。')
  editable(t)
  const entry = t.entries.find((v) => v.id === origin)
  if (!entry || entry.plan?.updated !== previous) throw Error('原计划已变化，请重新打开。')
  const plan = clean(next)
  const isManual = entry.role === 'user'
  patchThread(tid, (latest) => ({
    updated: Math.max(latest.updated + 1, Date.now()),
    title: isManual && latest.title === entry.plan?.title ? plan.title : latest.title,
    entries: latest.entries.map((v) =>
      v.id === origin ? { ...v, plan, ...(isManual ? { text: plan.goal || plan.title } : {}) } : v,
    ),
  }))
  notifyThread(tid, true)
  void saveLocal().catch(warn)
}

export function markPart(tid: string, origin: string, id: string, mark?: PlanPart['mark']) {
  const { plan } = current(tid, origin)
  putPlan(
    tid,
    origin,
    { ...plan, steps: plan.steps.map((step) => (step.id === id ? { ...step, mark } : step)) },
    plan.updated,
  )
}

export function pausePlan(tid: string) {
  const job = jobs().active[tid]
  if (!job) return
  set((s) => ({ active: { ...s.active, [tid]: { ...job, pause: true } } }))
  toast('已设置在本步结束后暂停。')
}
export function planBlock(t: Thread, step: PlanPart) {
  if (t.archived) return '请先把这条对话移回最近对话。'
  if (codeProduct(step.product) && !t.workspace) return '请先从输入框的加号菜单关联代码项目。'
  if (
    stepMode(step.product) !== 'chat' &&
    t.workspace &&
    t.workspace.id !== useCode.getState().workspace?.project?.id
  )
    return '请在编程工作台重新打开原工程「' + t.workspace.name + '」。'
}

export type RunSelection = {
  origin: string
  step: string
  updated: number
  all: boolean
  carryFiles: boolean
}
export async function executePlan(
  tid: string,
  choice: RunSelection,
  confirmed: Map<string, string | undefined>,
) {
  const { thread, plan } = current(tid, choice.origin)
  editable(thread)
  const { next } = summarize(thread, choice.origin, plan)
  if (!next || next.step.id !== choice.step || plan.updated !== choice.updated)
    throw Error('计划已变化，请重新核对待执行步骤。')
  const owner = scope()
  const job: RunningPlan = {
    origin: choice.origin,
    step: choice.step,
    token: id(),
    pause: false,
    all: choice.all,
  }
  const live = () => scope() === owner && jobs().active[tid]?.token === job.token
  set((s) => ({ active: { ...s.active, [tid]: job }, messages: { ...s.messages, [choice.origin]: '' } }))
  let completed = 0
  let message = ''
  let reviewing = false
  try {
    const first = plan.steps.findIndex((s) => s.id === choice.step)
    for (let index = first; index < plan.steps.length; index++) {
      if (!live()) return
      const { thread: source, plan: now } = current(tid, choice.origin)
      if (jobs().active[tid].pause) {
        message = '已按要求暂停。'
        break
      }
      if (
        now.updated !== choice.updated ||
        source.project !== thread.project ||
        source.workspace?.id !== thread.workspace?.id
      )
        throw Error('计划或项目已更改，后续步骤暂停。')
      if (busy(source) || source.entries.some((m) => m.state === 'queued'))
        throw Error('已有新的要求，连续执行已暂停。')
      const { rows } = summarize(source, choice.origin, now)
      const row = rows[index]
      if (settledPart(row.result.state)) continue
      if (index !== first && row.attempts.length)
        throw Error('下一步已有执行记录，请先核对后再决定是否重试。')
      const step = row.step
      if (missingSources(now, step)) throw Error('这一步缺少原计划的材料，请在调整计划里重新选择。')
      const problem = planBlock(source, step)
      if (problem) throw Error(problem)
      const actor = currentActor(source, step)
      if (actor.problem) throw Error(actor.problem)
      if (!actor.binding || !actor.signature || actor.signature !== confirmed.get(step.id))
        throw Error('此步的技能或模型方案已变更，请重新核对。')
      set((s) => ({ active: { ...s.active, [tid]: { ...s.active[tid], step: step.id } } }))
      const refId = id()
      await submit({
        thread: tid,
        refId,
        binding: actor.binding,
        quiet: true,
        skill: actor.skill?.id,
        mode: stepMode(step.product),
        carryFiles: choice.carryFiles,
        text: stepText(now, step, index),
        planStep: {
          origin: choice.origin,
          id: step.id,
          title: step.title,
          index,
          count: now.steps.length,
          product: step.product,
        },
      })
      if (!live()) return
      await saveLocal()
      if (!live()) return
      const after = current(tid, choice.origin)
      const result = summarize(after.thread, choice.origin, after.plan).rows.find(
        (r) => r.step.id === step.id,
      )
      if (result?.result.state !== 'completed') {
        message = result?.result.note || '本步没有完整回执，请核对后再继续。'
        break
      }
      completed++
      if (step.pauseAfter && summarize(after.thread, choice.origin, after.plan).next) {
        reviewing = true
        message = '已完成「' + step.title + '」。请先核对结果，再继续计划。'
        break
      }
      if (!choice.all) break
      const last = after.thread.entries.at(-1)
      if (last?.id !== result.result.message) throw Error('收到新的对话要求，已暂停后续步骤。')
    }
  } catch (e) {
    message = safeError(e)
  } finally {
    if (live()) {
      set((s) => {
        const active = { ...s.active }
        delete active[tid]
        return { active, messages: { ...s.messages, [choice.origin]: message } }
      })
      if (message) toast(message, reviewing ? 'ok' : 'alert')
      else if (completed) toast('「' + plan.title + '」本次完成 ' + completed + ' 步。')
    }
  }
}
