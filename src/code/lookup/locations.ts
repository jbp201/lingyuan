import type { AuditEntry } from '../../engine/contracts'
import type { TypeHint } from '../compiler/protocol'
import { actions, pathOf, type LookupAction } from './schema'

export const maxLocations = 12
export const maxPaths = 6
export const maxChars = 3600
const localId = /^(?:[0-9a-f]{64}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i
const prefix = (project: string) => 'code-1:' + project + ':'

export type Location = { path: string; line: number; column: number; length?: number }
const labels = {
  focus: '查询行',
  module: '模块',
  scope: '范围',
  section: '声明',
  imports: '依赖',
  incoming: '引入者',
  testImport: '测试引入',
  testCandidate: '测试候选',
  candidate: '候选',
  definition: '定义',
  hover: '类型',
  implementation: '实现',
  alias: '别名',
  read: '读取',
  write: '写入',
  declaration: '声明',
  dependency: '依赖',
  error: '诊断',
}
export type SavedLocation = Location & {
  version: string
  label: string
  symbol?: string
  code?: number
  extent?: string
}
export interface Page {
  action: LookupAction
  rows: SavedLocation[]
  hover?: TypeHint
}

// Keep the annotation on the page, not in the version-bound link target.
// Only plain text already present in this short, local receipt is displayed.
function readHint(value: unknown): TypeHint | undefined {
  if (!value || typeof value !== 'object') return
  const { signature, documentation, tags, limited } = value as TypeHint
  const valid = (s: unknown, limit: number) =>
    typeof s === 'string' && s.length > 0 && s.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s)
  if (
    !valid(signature, 440) ||
    (documentation !== undefined && !valid(documentation, 390)) ||
    (tags !== undefined &&
      (!Array.isArray(tags) || tags.length > 4 || !tags.every((tag) => valid(tag, 110))))
  )
    return
  return { signature, documentation, tags, limited: limited === true }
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
    const { action, source, rows, hover } = JSON.parse(step.result)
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
    for (const { path, line, column, length, role, name, code, range, read } of rows) {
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
      let extent: string | undefined
      if (
        action === 'map' &&
        Array.isArray(range) &&
        range.length === 2 &&
        coordinate(range[0]) &&
        coordinate(range[1]) &&
        range[0] <= line &&
        line <= range[1]
      ) {
        extent = 'L' + range[0] + (range[0] === range[1] ? '' : '–' + range[1])
        if (
          read &&
          coordinate(read.startLine) &&
          coordinate(read.endLine) &&
          read.startLine >= range[0] &&
          read.endLine >= read.startLine &&
          read.endLine <= range[1] &&
          (read.startLine !== range[0] || read.endLine !== range[1])
        )
          extent += ' · 建议阅读 L' + read.startLine + '–' + read.endLine
      }
      selected.push({
        path,
        line,
        column,
        length,
        version,
        label,
        symbol,
        extent,
        code: coordinate(code) ? code : undefined,
      })
    }
    if (known.size === versions.length)
      return {
        action,
        rows: selected,
        hover: action === 'hover' && rows[0]?.role === 'hover' ? readHint(hover) : undefined,
      }
  } catch {
    return
  }
}
