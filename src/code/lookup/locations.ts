import type { AuditEntry } from '../../engine/contracts'
import { actions, pathOf, type LookupAction } from './schema'

export const maxLocations = 12
export const maxPaths = 6
export const maxChars = 3600
const localId = /^(?:[0-9a-f]{64}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i
const prefix = (project: string) => 'code-1:' + project + ':'

export type Location = { path: string; line: number; column: number; length?: number }
const labels = {
  candidate: '候选',
  definition: '定义',
  alias: '别名',
  read: '读取',
  write: '写入',
  declaration: '声明',
  dependency: '依赖',
  error: '诊断',
}
export type SavedLocation = Location & { version: string; label: string; symbol?: string; code?: number }
export interface Page {
  action: LookupAction
  rows: SavedLocation[]
}

// Keep only the project id and one revision per distinct file on this device.
// The existing tool receipt already holds the paths and coordinates.
export function localReference(project: string, versions: Map<string, string>) {
  const ids = [...versions.values()]
  if (!ids.length || ids.length > maxPaths || !localId.test(project) || !ids.every((v) => localId.test(v)))
    return
  return prefix(project) + ids.join(',')
}

const coordinate = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 2_097_153
export function locations(step: AuditEntry, project: string): Page | undefined {
  if (
    step.name !== 'code_lookup' ||
    step.status !== 'success' ||
    step.risk !== 'read' ||
    !localId.test(project) ||
    typeof step.reference !== 'string' ||
    !step.reference.startsWith(prefix(project)) ||
    typeof step.result !== 'string' ||
    step.result.length > 4096
  )
    return
  try {
    const versions = step.reference.slice(prefix(project).length).split(',')
    if (versions.length > maxPaths || !versions.every((v) => localId.test(v))) return
    // A small model's context budget may clip a reply. Partial JSON and older
    // receipts are still readable in the trace, but have no navigation action.
    const { action, source, rows } = JSON.parse(step.result)
    if (
      source !== 'saved' ||
      !actions.includes(action) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > maxLocations
    )
      return
    const selected: SavedLocation[] = []
    const known = new Map<string, string>()
    for (const { path, line, column, length, role, name, code } of rows) {
      if (
        pathOf(path) !== path ||
        !coordinate(line) ||
        !coordinate(column) ||
        (length !== undefined && (!coordinate(length) || length > 160))
      )
        return
      const version = known.get(path) ?? versions[known.size]
      if (!version) return
      known.set(path, version)
      const label =
        typeof role === 'string' && Object.hasOwn(labels, role)
          ? labels[role as keyof typeof labels]
          : '位置'
      const symbol =
        typeof name === 'string' && /^#?[$_\p{ID_Start}][$_\p{ID_Continue}]{0,63}$/u.test(name)
          ? name
          : undefined
      selected.push({
        path,
        line,
        column,
        length,
        version,
        label,
        symbol,
        code: coordinate(code) ? code : undefined,
      })
    }
    if (known.size === versions.length) return { action, rows: selected }
  } catch {
    return
  }
}
