import type { Task, ChecklistRow } from '../planner/contracts'
import { normalize } from '../planner/tasks'
import { validId } from '../shared/lan'

// A schedule never carries local project IDs, conversation IDs, links to notes, alert settings,
// a file path or a provider binding. The receiver chooses those independently.
export type SharedTask = Pick<
  Task,
  | 'title'
  | 'start'
  | 'end'
  | 'zone'
  | 'location'
  | 'state'
  | 'priority'
  | 'milestone'
  | 'details'
  | 'checklist'
  | 'completed'
>
export type PlanPacket = { type: 'schedule'; link: string } & (
  | { action: 'invite'; value: SharedTask }
  | { action: 'join' | 'decline' | 'end' }
  | { action: 'seen'; revision: number }
  | { action: 'publish'; revision: number; value: SharedTask; proposal: string }
  | { action: 'version'; revision: number; value: SharedTask; accepted?: string; rejected?: string }
)
export function collect(item: SharedTask): SharedTask {
  return {
    title: item.title,
    details: item.details,
    start: item.start || undefined,
    end: item.end || undefined,
    zone: (item.start && item.zone) || undefined,
    location: item.location || undefined,
    state: item.state,
    priority: item.priority,
    milestone: item.milestone,
    completed: item.state === 'done' ? item.completed : undefined,
    checklist: item.checklist.map(({ id, title, done }) => ({ id, title, done })),
  }
}
export const sameTask = (a: SharedTask, b: SharedTask) =>
  JSON.stringify(collect(a)) === JSON.stringify(collect(b))
export function withShared(local: Task, value: SharedTask): Task {
  return normalize({
    ...local,
    ...collect(value),
    remindBefore: value.start ? local.remindBefore : undefined,
  })
}
const optional = (v: unknown, n: number) => v === undefined || (typeof v === 'string' && v.length <= n)
function readShared(value: SharedTask): SharedTask | undefined {
  try {
    if (
      !value ||
      typeof value.title !== 'string' ||
      typeof value.details !== 'string' ||
      typeof value.milestone !== 'boolean' ||
      typeof value.priority !== 'string' ||
      typeof value.state !== 'string' ||
      !optional(value.location, 240) ||
      !optional(value.start, 35) ||
      !optional(value.end, 35) ||
      !optional(value.zone, 90) ||
      (value.state === 'done' && !Number.isSafeInteger(value.completed)) ||
      !Array.isArray(value.checklist) ||
      value.checklist.length > 80
    )
      return
    const ids = new Set<string>()
    for (const step of value.checklist as ChecklistRow[]) {
      if (
        !step ||
        !validId(step.id) ||
        typeof step.title !== 'string' ||
        typeof step.done !== 'boolean' ||
        ids.has(step.id)
      )
        return
      ids.add(step.id)
    }
    return collect(normalize({ id: 'shared-task', created: 0, updated: 0, ...collect(value) }))
  } catch {
    return
  }
}
export function readPlanPacket(p: PlanPacket): PlanPacket | undefined {
  const { action, link } = p
  if (!validId(link)) return
  const type = 'schedule' as const
  if (action === 'end' || action === 'join' || action === 'decline') return { type, link, action }
  if (action === 'invite') {
    const value = readShared(p.value)
    return value ? { type, link, action, value } : undefined
  }
  if (action !== 'seen' && action !== 'version' && action !== 'publish') return
  const revision = p.revision
  if (!Number.isSafeInteger(revision) || revision < 1 || revision > 100000000) return
  if (action === 'seen') return { type, link, action, revision }
  const value = readShared(p.value)
  if (!value) return
  if (action === 'publish' && validId(p.proposal))
    return { type, link, action, revision, value, proposal: p.proposal }
  if (
    action === 'version' &&
    (p.accepted === undefined || validId(p.accepted)) &&
    (p.rejected === undefined || validId(p.rejected)) &&
    !(p.accepted && p.rejected)
  )
    return { type, link, action, revision, value, accepted: p.accepted, rejected: p.rejected }
}
