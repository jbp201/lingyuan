import type { AuditEntry, TaskFiles, ToolContext } from '../../engine/contracts'
import type { ProjectFile } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { FILE_BYTES, relativeName } from '../files'
import { outputPath } from '../present/records'
import { taskLabels } from './catalog'
import { npmReview, rootTaskPath } from './protocol'

export type Diagnostic = { path: string; line: number; column: number; code?: string }
export const version = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/i.test(s)
const limit = 10
const lineNumber = (n: unknown) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 10_000_000
const localId = /^(?:check:[a-f0-9]{64}:)?[a-zA-Z\d_-]{1,160}$/

// A process can print arbitrary strings. Its output can never choose a
// filename to read beyond the canonical, listed, supported text files.
const types =
  /\.(?:[cm]?[jt]s|[jt]sx|vue|svelte|html?|css|less|s[ac]ss|json|py|pyi|go|rs|java|kt|c|h|cc|cpp|hpp|cs|swift|dart|rb|php)$/iu
export function supportedPath(raw: unknown): raw is string {
  if (
    typeof raw !== 'string' ||
    !types.test(raw) ||
    raw.includes('[已隐藏]') ||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|(?:sk-|nap_|gh[pousr]_|github_pat_|glpat-)[\w-]{6,}/iu.test(raw)
  )
    return false
  try {
    return relativeName(raw) === raw && outputPath(raw) === raw
  } catch {
    return false
  }
}

export function supportedIssue(issue: Diagnostic) {
  return supportedPath(issue.path) && issue.line <= FILE_BYTES + 1 && issue.column <= FILE_BYTES + 1
}

export function parsedDiagnostics(text: string): Diagnostic[] | undefined {
  if (!text || text.length > 2500) return
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (
    !value ||
    typeof value !== 'object' ||
    'output' in value ||
    !(
      (value.status === 'finished' && value.exitCode === 0) ||
      (value.status === 'failed' &&
        (value.exitCode === null || (Number.isSafeInteger(value.exitCode) && value.exitCode > 0)))
    ) ||
    !Array.isArray(value.locations) ||
    !value.locations.length ||
    value.locations.length > limit
  )
    return

  const issues: Diagnostic[] = []
  for (const row of value.locations) {
    if (
      !row ||
      typeof row !== 'object' ||
      typeof row.path !== 'string' ||
      !lineNumber(row.line) ||
      !lineNumber(row.column) ||
      (row.code !== undefined && (typeof row.code !== 'string' || !/^TS\d{3,6}$/.test(row.code))) ||
      Object.keys(row).some((k) => !['path', 'line', 'column', 'code'].includes(k))
    )
      return
    try {
      if (relativeName(row.path) !== row.path) return
    } catch {
      return
    }
    issues.push({ path: row.path, line: row.line, column: row.column, code: row.code })
  }
  return issues
}

export function reported(step: AuditEntry): Diagnostic[] | undefined {
  if (
    !npmReview(step) ||
    step.risk !== 'command' ||
    step.decision !== 'allowed' ||
    step.args?.action !== 'npm_run' ||
    !rootTaskPath(step.args.path) ||
    !step.result ||
    typeof step.result !== 'string' ||
    (step.reference !== undefined && (typeof step.reference !== 'string' || !localId.test(step.reference)))
  )
    return
  const issues = parsedDiagnostics(step.result)
  if (!issues) return
  const value = JSON.parse(step.result)
  if (
    typeof value.name !== 'string' ||
    !/^[a-z][\w.:-]{0,62}$/i.test(value.name) ||
    value.name !== step.args.script ||
    step.summary !== 'npm run ' + value.name ||
    typeof value.kind !== 'string' ||
    !Object.hasOwn(taskLabels, value.kind) ||
    !Number.isSafeInteger(value.durationMs) ||
    value.durationMs < 0
  )
    return
  const passed = value.status === 'finished' && value.exitCode === 0 && step.status === 'success'
  const failed =
    value.status === 'failed' &&
    (value.exitCode === null || (Number.isSafeInteger(value.exitCode) && value.exitCode !== 0)) &&
    step.status === 'error'
  return passed || failed ? issues : undefined
}

const paths = (issues: Diagnostic[]) => [...new Set(issues.map((i) => i.path))]

/** No implicit opening of another directory, no recovery of an old lease.
 * A stale open editor can never be overwritten by this navigation. */
export function available(work: CodeWorkspace, path: string, knownVersion?: string) {
  if (!work.desktop || work.project?.kind !== 'desktop') return '请在原电脑打开已关联的本机项目。'
  if (!supportedPath(path)) return '只支持项目中可读的常用源码和配置文件。'
  const state = work.getState()
  if (state.opening || state.running || state.writing) return '请等待项目中的操作结束。'
  const key = path.toLowerCase()
  const files = state.files.filter((f) => f.path.toLowerCase() === key)
  if (files.length !== 1 || files[0].path !== path)
    return '当前项目清单中没有可确认的同名文件，请先核对项目与文件。'
  const size = files[0].size
  if (!Number.isSafeInteger(size) || size < 0 || size > FILE_BYTES)
    return '文件超过 2 MiB 或大小未知，无法定位。'
  if (work.isDirty(path)) return '当前文件有未保存的修改。请先保存或自行核对草稿。'
  const tabs = state.tabs.filter((t) => t.path.toLowerCase() === key)
  if (
    tabs.some(
      (t) =>
        t.path !== path ||
        !t.base ||
        t.text !== t.base.text ||
        (knownVersion && knownVersion !== t.base.version),
    )
  )
    return '编辑器中的文件与保存版不一致，请先核对已打开的文件。'
}

/** The digest binds this local hint to one exact result, request and
 * turn. It is not an authorization. Every click checks a live lease. */
async function binding(
  project: string,
  runId: string,
  id: string,
  reference: string,
  text: string,
  versions: (string | null)[],
) {
  const data = JSON.stringify([project, runId, id, reference, text, versions])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function capture(
  work: CodeWorkspace,
  lease: string,
  ctx: ToolContext,
  reference: string,
  text: string,
  check: () => void,
  before: readonly ProjectFile[],
): Promise<TaskFiles | undefined> {
  const issues = parsedDiagnostics(text)
  if (!issues || !localId.test(reference) || ctx.mode !== 'execute' || ctx.signal.aborted) return
  const project = work.assertCurrent(lease)
  if (!work.desktop || project.kind !== 'desktop' || !version(project.id)) return
  const versions: (string | null)[] = []
  for (const path of paths(issues)) {
    check()
    let digest: string | null = null
    const prior = before.find((item) => item.path === path)
    const now = work.getState().files.find((item) => item.path === path)
    // A script may have rewritten its inputs. The file index cannot prove
    // what the process inspected, but a changed stat already rules out a
    // confident link. Keep only the manual, explicitly reviewed route.
    if (
      prior &&
      now &&
      prior.size === now.size &&
      Number.isFinite(now.modified) &&
      prior.modified === now.modified &&
      issues.some((item) => item.path === path && supportedIssue(item)) &&
      !available(work, path)
    ) {
      try {
        // No requested version: this existing IPC returns metadata only.
        // Do not retry with read() or recover files that are off the list.
        const file = await work.projectResult(path, lease)
        if (
          !file.bytes &&
          Number.isSafeInteger(file.size) &&
          file.size === now.size &&
          file.size <= FILE_BYTES &&
          version(file.version) &&
          !available(work, path, file.version)
        )
          digest = file.version
      } catch {
        /* Optional metadata failure must never trigger a repeat command. */
      }
    }
    versions.push(digest)
  }
  check()
  const bound = await binding(project.id, ctx.runId, ctx.callId, reference, text, versions)
  check()
  return { project: project.id, binding: bound, versions }
}

export async function savedVersion(step: AuditEntry, project: string, entry: string, index: number) {
  const stale = () => Error('这条记录与当前对话或项目不符，不能据此定位。')
  const rows = reported(step)
  if (!rows?.[index] || !supportedIssue(rows[index])) throw stale()
  const proof = step.taskFiles
  if (proof === undefined) return
  const distinct = paths(rows)
  if (
    !proof ||
    proof.project !== project ||
    !version(project) ||
    !version(proof.binding) ||
    !Array.isArray(proof.versions) ||
    proof.versions.length !== distinct.length ||
    !proof.versions.every((v) => v === null || version(v)) ||
    !step.reference ||
    (await binding(project, entry, step.id, step.reference, step.result!, proof.versions)) !== proof.binding
  )
    throw stale()
  return proof.versions[distinct.indexOf(rows[index].path)] ?? undefined
}
