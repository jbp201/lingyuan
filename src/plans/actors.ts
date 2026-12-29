import { data, useData } from '../core/app'
import { resolveConversation } from '../core/conversation-model'
import { account, useAccount } from '../core/models'
import { builtin } from '../core/skills'
import type { Data, Thread, Binding } from '../core/types'
import type { StationSnapshot } from '../engine'
import type { PlanPart } from './state'

type Settings = Pick<Data, 'projects' | 'bindings' | 'activeBinding' | 'skills'>

export function routeDetail(item: Binding, snapshot?: StationSnapshot) {
  const route = item.route
  if (route.kind === 'station') {
    const token =
      snapshot?.profile?.id === route.accountId
        ? snapshot?.tokens.find((t) => t.id === route.tokenId && t.group === route.group)
        : undefined
    return [
      route.group,
      route.model,
      token?.name ? '令牌「' + token.name + '」' : '令牌 #' + route.tokenId,
    ].join(' · ')
  }
  if (route.kind === 'custom') {
    let host = '自定义'
    try {
      host = new URL(route.baseUrl).host
    } catch {
      /* Display only a valid host. */
    }
    return host + ' · ' + route.model
  }
  return 'DeepSeek · ' + route.model
}

const showsName = (label: string, name: string) => label === name || label.startsWith(name + ' · ')
export function routeOption(item: Binding, snapshot?: StationSnapshot) {
  const label = routeDetail(item, snapshot)
  return showsName(label, item.name) ? label : item.name + ' · ' + label
}

function catalog(settings: Settings, snapshot?: StationSnapshot, thread?: Thread, project?: string) {
  const skills = [...builtin, ...settings.skills]
  const choose = (part: Pick<PlanPart, 'binding' | 'role'> = {}) => {
    const selected = thread && part.binding ? { ...thread, chatBinding: part.binding } : thread
    const choice = resolveConversation(settings, snapshot, selected, project, part.binding)
    const role = part.role ?? thread?.skill
    const skill = role ? skills.find((s) => s.id === role) : undefined
    const missingRole = !!role && !skill
    const roleName = skill?.name || (missingRole ? '技能已移除' : '灵元通用')
    const model = choice.saved
    const label = model ? routeDetail(model, snapshot) : choice.id ? '方案已移除' : '暂未选模型'
    const problem = missingRole
      ? '技能已移除，请在计划里重新选择。'
      : choice.problem || (!choice.binding ? '请先选择模型方案。' : '')
    return {
      ...choice,
      problem,
      label,
      alias: model && !showsName(label, model.name) ? model.name : '',
      roleName,
      skill,
      missingRole,
      // The confirmation is scoped to this run and never written to a task or sent to a peer.
      signature:
        choice.binding && !problem
          ? JSON.stringify([choice.binding.id, choice.binding.route, skill?.id, skill?.name, skill?.system])
          : undefined,
    }
  }
  return { choose, skills, bindings: settings.bindings, snapshot }
}

export function currentActor(thread: Thread, part: PlanPart) {
  return catalog(data(), account().snapshot, thread).choose(part)
}

export function useActors(thread?: Thread, project?: string) {
  const projects = useData((s) => s.projects)
  const bindings = useData((s) => s.bindings)
  const activeBinding = useData((s) => s.activeBinding)
  const skills = useData((s) => s.skills)
  const snapshot = useAccount((s) => s.snapshot)
  return catalog({ projects, bindings, activeBinding, skills }, snapshot, thread, project)
}

export type StepCatalog = ReturnType<typeof useActors>
