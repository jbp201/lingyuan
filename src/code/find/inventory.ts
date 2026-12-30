import type { ProjectFile } from '../contracts'
import { FILE_BYTES, relativeName } from '../files'
import { redact } from '../../engine/common'
import { compileInclude, maySearch } from './glob'

export type Filter = { path?: string; prefix?: string; include?: string }

function scope(raw?: string, prefix = false) {
  if (raw === undefined || raw === '' || (!prefix && raw === '.')) return ''
  if (typeof raw !== 'string' || raw.length > 602) throw Error('请使用项目相对路径。')
  const path = raw.replaceAll('\\', '/').replace(/^\.\//, '')
  if (!path) return ''
  if (prefix) {
    // Historical prefixes may end partway through a filename, e.g. "main.".
    if (
      path.startsWith('/') ||
      /[\p{Cc}\p{Cf}\p{Cs}:*?"<>|]/u.test(path) ||
      path.split('/').some((part) => part === '..')
    )
      throw Error('请使用项目内的路径前缀。')
    return path
  }
  return relativeName(path.replace(/\/+$/, ''))
}

// Preserve the list tool's literal prefix while "path" means one concrete
// file or a directory and its children (never a sibling sharing its prefix).
export function inventory(files: ProjectFile[], filter: Filter) {
  const path = scope(filter.path)
  const prefix = scope(filter.prefix, true)
  const include = compileInclude(filter.include)
  const seen = new Set<string>()
  const list: ProjectFile[] = []
  let oversized = 0
  for (const file of files) {
    const key = file.path
    if (
      !key ||
      seen.has(key) ||
      !key.startsWith(prefix) ||
      (path && key !== path && !key.startsWith(path + '/'))
    )
      continue
    try {
      if (relativeName(key) !== key) continue
    } catch {
      continue
    }
    if (!maySearch(key) || redact(key) !== key || !include(key)) continue
    seen.add(key)
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > FILE_BYTES) {
      oversized++
      continue
    }
    list.push(file)
  }
  // No locale-dependent collation, fallbacks or duplicate aliases across hosts.
  list.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { list, oversized }
}
