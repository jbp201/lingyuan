import type { Binding, ModelSet, Thread } from './types'
import type { Model, Route, Token, StationSnapshot } from '../engine'
import { availableModels, tokenIssue } from '../engine/catalog'
import { account, bindingProblem, engine, stationBinding } from './models'
import { data, id, patchThread, scope, show, threadById, ui, update } from './app'
import { preferredProtocol, requestRoute } from './task-mode'
import { effectiveThinking } from '../engine/effort'
import { skillById } from './skills'
import { editCodeDraft, useProjectChat } from './project-chat'
import { useCode } from './workspace'

type Destination = {
  owner: string
  page: 'home' | 'thread' | 'code'
  tid?: string
  project?: string
  folder?: string
}

export function modelTarget(thread: Thread | undefined, code: boolean): Destination {
  const screen = ui()
  return {
    owner: scope(),
    page: code ? 'code' : thread ? 'thread' : 'home',
    tid: thread?.id,
    project: thread?.project ?? (code ? undefined : screen.project),
    folder: code
      ? useCode.getState().workspace?.project?.id
      : (thread ? thread.workspace : screen.nextWorkspace)?.id,
  }
}
export function isModelTarget(target: Destination) {
  const screen = ui()
  const thread = threadById(target.tid)
  if (target.owner !== scope() || screen.page !== target.page || thread?.origin || (target.tid && !thread))
    return false
  if (target.page === 'code') {
    return (
      !!target.folder &&
      useCode.getState().workspace?.project?.id === target.folder &&
      useProjectChat.getState().session?.active === (target.tid ?? '') &&
      (!thread || thread.workspace?.id === target.folder)
    )
  }
  return (
    screen.thread === target.tid &&
    (thread ? thread.project : screen.project) === target.project &&
    (thread ? thread.workspace : screen.nextWorkspace)?.id === target.folder
  )
}
export function pinModel(target: Destination, key?: string) {
  if (!isModelTarget(target)) throw Error('对话或项目已切换，请在对应的输入框选择模型。')
  if (key) {
    const binding = data().bindings.find((b) => b.id === key)
    if (!binding) throw Error('原方案已移除，请重新选择。')
    const reason = bindingProblem(binding)
    if (reason) throw Error(reason)
  }
  if (target.tid) patchThread(target.tid, () => ({ chatBinding: key }))
  else if (target.page === 'code') editCodeDraft({ nextBinding: key })
  else show({ nextBinding: key })
}

export type SetRecipe = Pick<ModelSet, 'bindingId' | 'mode' | 'effort' | 'skill'>

export function modelSetProblem(
  s: SetRecipe,
  binding: Option | undefined,
  role: string | undefined,
  snapshot?: StationSnapshot,
) {
  const route = binding?.stored?.route
  if (!route) return '方案已移除'
  if (binding?.issue) return binding.issue
  if (s.skill && !role) return '技能已移除'
  const actual = requestRoute(route, s.mode === 'auto' ? 'execute' : s.mode, snapshot)
  return effectiveThinking(actual, s.effort) !== s.effort ? '原思考强度不可用' : ''
}

export function pinModelSet(target: Destination, row: ModelSet) {
  if (!data().modelSets?.includes(row)) throw Error('组合已经变化，请重新选择。')
  const binding = data().bindings.find((b) => b.id === row.bindingId)
  const { snapshot } = account()
  const option = binding && savedOptions([binding], snapshot)[0]
  const problem = modelSetProblem(row, option, skillById(row.skill)?.name, snapshot)
  if (problem) throw Error(problem + '。请到常用组合里更新。')
  pinModel(target, row.bindingId)
}

export function routeKey(route: Route) {
  if (route.kind === 'station')
    return JSON.stringify([
      route.kind,
      route.accountId,
      route.tokenId,
      route.group,
      route.model,
      route.protocol,
    ])
  return JSON.stringify(route)
}

export type Option = {
  id: string
  name: string
  detail: string
  source?: string
  words: string
  issue?: string
  stored?: Binding
  model?: Model
}
export function savedOptions(items: Binding[], s?: StationSnapshot): Option[] {
  return items.map((binding) => {
    const route = binding.route
    const token =
      route.kind === 'station'
        ? s?.tokens.find((t) => t.id === route.tokenId && t.group === route.group)
        : undefined
    const where =
      route.kind === 'station'
        ? [route.group, token?.name, token?.suffix ? '尾号 ' + token.suffix.slice(-4) : '']
            .filter(Boolean)
            .join(' · ')
        : route.kind === 'deepseek'
          ? 'DeepSeek'
          : '自定义'
    const detail = [where, route.protocol].join(' · ')
    const name = binding.name || route.model
    return {
      id: binding.id,
      name,
      detail,
      source: where,
      words: [name, detail, route.model].join(' ').toLowerCase(),
      stored: binding,
      issue: bindingProblem(binding, s) || undefined,
    }
  })
}
const names = new Intl.Collator('zh-CN', { numeric: true })

export function groupOptions(
  s: StationSnapshot,
  token: Token,
  saved: Binding[],
  enabled: ReadonlySet<string>,
  current?: Binding,
): Option[] {
  const records = new Map<string, Binding>()
  for (const b of saved) {
    const r = b.route
    if (
      r.kind === 'station' &&
      r.accountId === s.profile?.id &&
      r.group === token.group &&
      r.tokenId === token.id &&
      (!records.has(r.model) || current?.id === b.id)
    )
      records.set(r.model, b)
  }
  return availableModels(s, token)
    .filter((m) => m.protocols.length > 0 && enabled.has(m.name))
    .map((model) => {
      const match = records.get(model.name)
      const stored = match && model.protocols.includes(match.route.protocol) ? match : undefined
      const protocol = stored?.route.protocol ?? preferredProtocol(model)
      const detail = [model.vendor, protocol].filter(Boolean).join(' · ')
      const option = {
        id: stored?.id ?? 'offer-' + model.name,
        name: model.name,
        model,
        detail,
        words: [model.name, detail, stored?.name, token.group].filter(Boolean).join(' ').toLowerCase(),
        stored,
      }
      return option
    })
    .sort(
      (left, right) =>
        Number(right.id === current?.id) - Number(left.id === current?.id) ||
        Number(!!right.stored) - Number(!!left.stored) ||
        names.compare(left.name, right.name),
    )
}

export type AllowedModels = {
  snapshot: StationSnapshot
  group: string
  names: ReadonlySet<string>
}

export async function fetchAllowed(snapshot: StationSnapshot, group: string, signal: AbortSignal) {
  const names = new Set(await engine.station.models(group, signal))
  signal.throwIfAborted()
  return { snapshot, group, names }
}

/** Pin only the exact group whose listing was displayed. The station checks
 * account permissions again when a task starts, before loading a token key. */
export function pinStation(target: Destination, catalog: AllowedModels, token: Token, choice: Model) {
  const latest = account().snapshot
  if (
    !isModelTarget(target) ||
    account().reauth ||
    !latest?.profile ||
    !latest.sessionId ||
    latest !== catalog.snapshot ||
    token.group !== catalog.group
  )
    throw Error('登录、分组或对话已变化，请重新选择。')
  const selected = latest.tokens.find((t) => t.id === token.id && t.group === token.group)
  if (!selected || tokenIssue(selected) || !catalog.names.has(choice.name))
    throw Error('该组合不可用，请刷新模型目录。')
  const route = stationBinding(latest, selected, choice.name, preferredProtocol(choice))
  const same = data().bindings.find((b) => routeKey(b.route) === routeKey(route))
  if (same) {
    pinModel(target, same.id)
    return
  }
  const entry: Binding = {
    id: id(),
    route,
    name: selected.group + ' · ' + route.model,
    created: Date.now(),
  }
  update((state) => ({ bindings: [entry, ...state.bindings] }))
  pinModel(target, entry.id)
}
