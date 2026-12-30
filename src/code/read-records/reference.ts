import type { ToolArgs } from '../../engine/contracts'
import type { FileSnapshot } from '../contracts'

// Only revision ids and the exact bounds of this page live in a device
// reference. The original audit log remains the only saved copy of text.
export const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[a-f0-9]{64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.test(value)
export const readPrefix = 'read-page-1:'
export const searchPrefix = 'search-page-1:'
export const maxFiles = 35
export const pageChars = 16_000

export function searchReference(project: string, versions?: string[]) {
  if (!identifier(project)) return
  // An unversioned host can display this original record but cannot jump.
  const refs =
    versions && versions.length <= maxFiles && versions.every(identifier) ? versions.join(',') : ''
  return searchPrefix + project + ':' + refs
}

export function readReference(project: string, file: FileSnapshot, args: ToolArgs, payload: string) {
  if (!identifier(project) || !identifier(file.version)) return
  const part = JSON.parse(payload)
  const value: string = part.text
  const lines = value.split('\n')
  const start = Number(args.startLine ?? 1),
    column = Number(args.startColumn ?? 1)
  const fields = [
    start,
    column,
    value.length,
    start + lines.length - 1,
    lines.at(-1)!.length + (lines.length === 1 ? column : 1),
    part.totalLines ?? 0,
    part.next?.startLine ?? 0,
    part.next?.startColumn ?? 0,
  ]
  return readPrefix + project + ':' + file.version + ':' + fields.join(',')
}
