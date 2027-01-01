import type { AuditEntry, Tool, ToolArgs } from '../engine/contracts'
import { relativeName } from '../code/files'
import { maskText } from '../shared/credential-preview'

export const maxTargets = 6
export function projectPaths(value: string): { names: string[]; error?: string } {
  const names: string[] = []
  const identities = new Set<string>()
  for (const line of value.split(/\r?\n/u)) {
    const input = line.trim()
    if (!input) continue
    try {
      const path = relativeName(input)
      if (path.length > 200 || /[\p{Cf}\p{Cs}\u2028\u2029]/u.test(path) || maskText(path) !== path)
        throw Error()
      const key = path.normalize('NFC').toLowerCase()
      if (identities.has(key)) return { names, error: '有重名文件，请只保留一项。' }
      if (names.length >= maxTargets) return { names, error: '每次最多指定 ' + maxTargets + ' 个文件。' }
      if ([...identities].some((n) => n.startsWith(key + '/') || key.startsWith(n + '/')))
        return { names, error: '文件和目录名称冲突，请核对路径。' }
      identities.add(key)
      names.push(path)
    } catch {
      return { names, error: '请填写项目内可用的相对文本路径，每行一份，最长 200 字符。' }
    }
  }
  return { names }
}
export function confirmedNames(value: unknown): value is string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > maxTargets ||
    value.some((p) => typeof p !== 'string' || p.length > 200)
  )
    return false
  const { names, error } = projectPaths(value.join('\n'))
  return !error && names.length === value.length && names.every((p, i) => p === value[i])
}

type FileState = 'saved' | 'syntax'
/** The model may suggest names in its arguments or final answer. Only the
 * matching local checkpoint, permission decision and complete saved list
 * can count. Never turn a partial acknowledgment into a new write. */
export function projectProgress(paths: readonly string[], steps: readonly AuditEntry[] = []) {
  const results = new Map<string, FileState>()
  let uncertain = false
  for (const step of steps) {
    if (step.name !== 'edit_files' || step.status !== 'success') continue
    if (step.risk !== 'write' || step.decision !== 'allowed' || !step.reference) {
      uncertain = true
      continue
    }
    try {
      const reported = JSON.parse(step.result || '')
      const saved: unknown = reported.saved
      if (
        reported.checkpoint !== step.reference ||
        !Array.isArray(saved) ||
        !saved.length ||
        (reported.savedCount !== undefined && reported.savedCount !== saved.length) ||
        saved.some((path) => typeof path !== 'string' || !paths.includes(path)) ||
        new Set(saved).size !== saved.length
      ) {
        uncertain = true
        continue
      }
      const diagnostics = Array.isArray(reported.syntax?.files) ? reported.syntax.files : []
      for (const path of saved) {
        const problem = diagnostics.some(
          (f: { path?: string; positions?: unknown[] }) => f?.path === path && f.positions?.length,
        )
        results.set(path, problem ? 'syntax' : 'saved')
      }
      if (
        reported.syntax?.issues &&
        !diagnostics.some((f: { positions?: unknown[] }) => f?.positions?.length)
      )
        uncertain = true
    } catch {
      uncertain = true
    }
  }
  const missing = paths.filter((p) => !results.has(p))
  const issues = paths.filter((p) => results.get(p) === 'syntax')
  return { results, missing, issues, uncertain, done: !uncertain && missing.length === 0 }
}

/** A restricted write still goes through the same file versions, diff,
 * approvals, lease checks and undo path. The whole batch must be in scope.
 * A single optional follow-up may only address files still missing. */
export function scopedEdits(
  tool: Tool,
  selected: readonly string[],
  remainder?: () => readonly string[] | undefined,
): Tool {
  function allowed(args: ToolArgs) {
    const files = args.files
    const rest = remainder?.()
    if (!Array.isArray(files) || !files.length) throw Error('需要指定项目文件。')
    for (const file of files) {
      const path = relativeName(file?.path)
      if (!selected.includes(path) || (rest && !rest.includes(path)))
        throw Error('本批未执行。只可写入交付清单中允许的文件，补做时不能再改已有回执的文件。请核对范围。')
    }
  }
  return {
    ...tool,
    description: tool.description + ' 本次只允许写入用户指定的文件。补做时仅限缺少的文件。',
    async prepare(args, ctx) {
      allowed(args)
      if (!tool.prepare) throw Error('项目暂无法准备差异。')
      return tool.prepare(args, ctx)
    },
    async execute(args, ctx) {
      allowed(args)
      return tool.execute(args, ctx)
    },
  }
}
