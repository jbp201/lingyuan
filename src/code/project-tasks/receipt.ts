import type { CommandResult, ProjectFile } from '../contracts'
import { relativeName } from '../files'
import type { TaskStamp } from './catalog'
import { testCounts } from './counts'

type Issue = { path: string; line: number; column: number; code?: string }
const positive = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 10_000_000

function location(raw: string, directory: string | undefined, known: Map<string, string>) {
  let path = raw.trim().replace(/\\/g, '/')
  if (/^file:\/\/\//i.test(path)) {
    try {
      path = decodeURIComponent(path.slice(8))
    } catch {
      return
    }
  }
  const root = directory?.replace(/\\/g, '/').replace(/\/$/, '')
  if (root && path.toLowerCase().startsWith(root.toLowerCase() + '/')) path = path.slice(root.length + 1)
  try {
    const file = relativeName(path.replace(/^\.\//, ''))
    if (/[\p{Cf}]|\b(?:sk-|nap_|ghp_|github_pat_)/iu.test(file)) return
    return known.get(file.toLowerCase())
  } catch {
    return
  }
}

// Project output is untrusted. Return only counts and locations that match
// saved files in this lease. Do not send compiler messages or snippets.
export function taskReceipt(
  task: TaskStamp,
  result: CommandResult,
  directory: string | undefined,
  files: readonly ProjectFile[],
  budget = 2500,
) {
  const known = new Map(files.map((f) => [f.path.toLowerCase(), f.path]))
  const issues: Issue[] = []
  const reported = task.kind === 'test' ? testCounts(result.output) : undefined
  let prior: string | undefined
  let more = false
  const add = (path: string | undefined, at: string, column: string, code?: string) => {
    const line = Number(at),
      col = Number(column)
    if (!path || !positive(line) || !positive(col)) return
    if (issues.some((x) => x.path === path && x.line === line && x.column === col && x.code === code))
      return
    if (issues.length >= 10) {
      more = true
      return
    }
    issues.push({ path, line, column: col, ...(code ? { code } : {}) })
  }
  for (const raw of result.output.split(/\r?\n/)) {
    if (raw.length > 1800) continue
    const text = raw.replace(/\x1b\[[0-9;]*m/g, '').trim()
    if (!text) continue
    const ts = /^(.{1,700}?)\((\d+),\s*(\d+)\)\s*:\s*(?:error|warning)\s+(TS\d{3,6})\b/i.exec(text)
    if (ts) {
      add(location(ts[1], directory, known), ts[2], ts[3], ts[4].toUpperCase())
      continue
    }
    const lint = prior && /^(\d+):(\d+)\s+(?:error|warning)\b/i.exec(text)
    if (lint) {
      add(prior, lint[1], lint[2])
      continue
    }
    const site = /^(?:at\s+(?:[^()]{1,140}\s+\()?|location:\s*)?(.{1,700}?):(\d+):(\d+)(?:\)|\s|:|$)/i.exec(
      text,
    )
    if (site) {
      add(location(site[1], directory, known), site[2], site[3])
      continue
    }
    prior =
      task.kind === 'lint' && /\.[cm]?[jt]sx?$/i.test(text) ? location(text, directory, known) : undefined
  }
  const process = { status: result.status, exitCode: result.exitCode }
  const render = () =>
    JSON.stringify({
      ...process,
      name: task.name,
      kind: task.kind,
      durationMs: result.durationMs,
      ...(reported ? { reported } : {}),
      ...(issues.length ? { locations: issues } : {}),
      ...(result.truncated || more ? { partial: true } : {}),
      note: '仅表示进程状态。数字和位置来自输出，原文留在本机。',
    })
  const cap = Math.min(budget, 2500)
  while (issues.length && render().length > cap) {
    issues.pop()
    more = true
  }
  const text = render()
  if (text.length <= cap) return text
  const brief = JSON.stringify(process)
  if (brief.length <= cap) return brief
  const shortest = JSON.stringify(result.status)
  return shortest.length <= cap ? shortest : cap >= 2 ? '{}' : '0'
}
