import { create } from 'zustand'
import { data, scope, safeError, update, saveLocal, toast } from './app'
import { defaultSystem } from './runner'
import { chooseRoute, engine, getBinding } from './models'
import { skillById } from './skills'
import type { FlowProgress, Binding, Skill, WorkflowStep } from './types'
type Frozen = { index: number; step: WorkflowStep; role: Skill; binding: Binding }
type Job = { owner: string; control: AbortController; plan: Frozen[]; from: number }
type State = { active: Record<string, Job>; errors: Record<string, string> }
export const useJobs = create<State>(() => ({ active: {}, errors: {} }))
const get = useJobs.getState
function cancel() {
  for (const task of Object.values(get().active)) task.control.abort()
  useJobs.setState({ active: {}, errors: {} })
}
window.addEventListener('lingyuan:sign-out', cancel)
window.addEventListener('lingyuan:scope-leave', cancel)

export function saveProgress(progress: FlowProgress) {
  update((s) => ({
    workflowRuns: [
      { ...progress, updated: Date.now() },
      ...s.workflowRuns.filter((r) => r.id !== progress.id),
    ],
  }))
}
function steps(item: FlowProgress, all: boolean): Frozen[] {
  const start = item.outputs.length
  const plan: Frozen[] = []
  for (let index = start; index < (all ? item.flow.steps.length : start + 1); index++) {
    const step = item.flow.steps[index]
    const binding = step.binding ? getBinding(step.binding) : chooseRoute()
    if (!binding) {
      if (step.binding) throw new Error('第 ' + (index + 1) + ' 步指定的模型已移除。')
      return []
    }
    const role = skillById(step.role)
    if (!role) throw new Error('第 ' + (index + 1) + ' 步指定的技能已移除。')
    plan.push(structuredClone({ step, binding, role, index }))
  }
  return plan
}
export function stopWorkflow(id: string) {
  get().active[id]?.control.abort()
}
export async function runWorkflow(id: string, all = false) {
  if (get().active[id]) return
  let current = data().workflowRuns.find((r) => r.id === id)
  if (!current?.input.trim() || current.outputs.length >= current.flow.steps.length) return
  const plan = steps(current, all)
  if (!plan.length) return
  const owner = scope()
  const job: Job = { owner, control: new AbortController(), plan, from: current.outputs.length }
  const mode = data().thinking
  const { signal } = job.control
  const live = () => scope() === owner && get().active[id] === job
  useJobs.setState((s) => ({ active: { ...s.active, [id]: job }, errors: { ...s.errors, [id]: '' } }))
  let issue = ''
  try {
    for (const { index, step, role, binding } of plan) {
      if (!live() || signal.aborted) return
      const fresh = data().workflowRuns.find((r) => r.id === id)
      if (!fresh || fresh.input !== current.input || fresh.outputs.length !== index)
        throw new Error('任务记录已变化，请核对后继续。')
      const liveRoute = getBinding(binding.id)
      if (!liveRoute || JSON.stringify(liveRoute.route) !== JSON.stringify(binding.route))
        throw new Error('已选方案发生变化，本次执行已暂停。')
      const task = [
        '总目标为 ' + current.flow.title,
        '本步要求为 ' + step.task,
        '原始材料\n' + current.input,
        '此前各步的结果\n' + current.outputs.map((v, j) => '第 ' + (j + 1) + ' 步\n' + v).join('\n'),
      ].join('\n\n')
      const answer = await engine.run(
        {
          mode: 'chat',
          route: binding.route,
          thinking: mode,
          instructions: defaultSystem + '\n' + role.system,
          messages: [{ role: 'user', content: task }],
        },
        { signal },
      )
      if (!live() || signal.aborted) return
      if (answer.status !== 'completed') throw new Error(answer.error || '本步骤未完成')
      current = {
        ...current,
        outputs: [...current.outputs, answer.text],
        executed: [
          ...(current.executed || []),
          { step: index, model: binding.route.model, label: binding.name },
        ],
      }
      saveProgress(current)
      await saveLocal()
    }
    if (live()) toast('「' + current.flow.title + '」已完成 ' + plan.length + ' 步。')
  } catch (e) {
    if (live() && !signal.aborted) {
      issue = safeError(e)
      toast(issue, 'alert')
    }
  } finally {
    if (live()) {
      const active = { ...get().active }
      delete active[id]
      useJobs.setState((s) => ({
        active,
        errors: { ...s.errors, [id]: signal.aborted ? '本次执行已停止，已完成的步骤仍保留。' : issue },
      }))
    }
  }
}
