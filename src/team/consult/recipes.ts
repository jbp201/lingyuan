import type { Thinking } from '../../engine'
import { bindingProblem } from '../../core/models'
import { data } from '../../core/app'
import { effectiveThinking } from '../../engine/effort'
import { presets } from '../presets'
import type { TeamPreset } from '../contracts'
import type { Choices, LocalProposal } from './ticket'

// Only built-in role keys, local binding IDs, and effort. Keep the question,
// role text and all provider credentials out of the template.
export type RecipeSeat = { skill: string; binding: string; effort: Thinking }
export type TeamRecipe = { id: string; name: string; preset: TeamPreset; seats: RecipeSeat[] }

export function seatsFor(draft: Choices) {
  const chosen = draft.members.filter((m) => draft.selected.has(m.id))
  if (chosen.length < 2 || chosen.length > 4) throw Error('请选择两至四名成员。')
  return chosen.map((m) => {
    const binding = data().bindings.find((b) => b.id === m.binding)
    if (!binding || bindingProblem(binding)) throw Error('请先更新「' + m.name + '」的模型方案。')
    if (m.effort && m.effort !== effectiveThinking(binding.route, m.effort))
      throw Error('请重新选择思考档位。')
    return { skill: m.skill, binding: binding.id, effort: m.effort ?? 'auto' }
  })
}
export function summary(recipe: TeamRecipe) {
  const base = presets[recipe.preset]
  if (!base) return { labels: [], missing: [], problem: '分工类型已变化' }
  const labels: string[] = [],
    missing: string[] = []
  for (const seat of recipe.seats) {
    const role = base.members.find((row) => row[1] === seat.skill)
    if (!role || labels.includes(role[0])) return { labels, missing, problem: '角色已变化' }
    labels.push(role[0])
    const option = data().bindings.find((b) => b.id === seat.binding)
    if (!option || bindingProblem(option) || effectiveThinking(option.route, seat.effort) !== seat.effort)
      missing.push(role[0])
  }
  return { labels, missing, problem: labels.length < 2 || labels.length > 4 ? '请重新选择成员' : '' }
}
export function recallTeam(row: TeamRecipe, ticket: Pick<LocalProposal, 'membersFor'>) {
  const info = summary(row)
  if (info.problem) throw Error(info.problem)
  const selected = new Set<string>()
  const members = ticket.membersFor(row.preset).map((m) => {
    const seat = row.seats.find((s) => s.skill === m.skill)
    if (!seat) return m
    selected.add(m.id)
    // An unavailable binding is never substituted with the current primary model.
    return { ...m, binding: info.missing.includes(m.name) ? '' : seat.binding, effort: seat.effort }
  })
  if (selected.size !== row.seats.length) throw Error('角色配置已变化，请重新选择。')
  return { choices: { preset: row.preset, members, selected }, missing: info.missing }
}
