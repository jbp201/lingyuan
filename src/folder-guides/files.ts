import type { CodeWorkspace } from '../code/workspace'
import type { Document, Guide } from './model'
import { directoryFor, IMPORT_LIMIT, isGuidePath, pathKey, validPath } from './model'

export type SourceIssue = 'draft' | 'changed' | 'missing' | 'oversize'
export type IssueMap = Record<string, SourceIssue>
export const descriptions: Record<SourceIssue, string> = {
  draft: '编辑器有未保存的修改，请先保存或放弃该文件的草稿。',
  changed: '源文件已更新，请对照新版本。',
  missing: '未能读取源文件，请检查位置和授权。',
  oversize: '源文件超过 64 KiB，请复制所需片段新建本机约定。',
}

export function fileDraft(workspace: CodeWorkspace, path: string) {
  const kind = workspace.project?.kind
  if (!kind) return true
  const normalized = pathKey(kind, path)
  return workspace
    .getState()
    .tabs.some((tab) => pathKey(kind, tab.path) === normalized && workspace.isDirty(tab.path))
}
export function availableDirectory(workspace: CodeWorkspace, directory: string) {
  const kind = workspace.project?.kind
  if (!kind) return false
  if (!directory) return true
  const prefix = pathKey(kind, directory) + '/'
  return workspace
    .getState()
    .files.some((item) => pathKey(kind, item.path).startsWith(prefix) && validPath(item.path))
}

export type FileCheck =
  { issue: SourceIssue; candidate?: undefined } | { issue?: undefined; candidate: Document }
/** All file reads use the existing lease-bound path checks. An editor
 * buffer is never accepted in place of a saved version. */
export async function readGuideFile(
  workspace: CodeWorkspace,
  lease: string,
  path: string,
  assertLive: () => void,
): Promise<FileCheck> {
  assertLive()
  workspace.assertCurrent(lease)
  if (!isGuidePath(path)) return { issue: 'missing' }
  if (fileDraft(workspace, path)) return { issue: 'draft' }
  try {
    const source = await workspace.read(path, lease)
    assertLive()
    workspace.assertCurrent(lease)
    if (source.path !== path) return { issue: 'missing' }
    if (source.size > IMPORT_LIMIT) return { issue: 'oversize' }
    if (fileDraft(workspace, path)) return { issue: 'draft' }
    return {
      candidate: {
        kind: 'file',
        id: crypto.randomUUID(),
        path,
        directory: directoryFor(path),
        text: source.text,
        version: source.version,
        enabled: false,
      },
    }
  } catch {
    assertLive()
    workspace.assertCurrent(lease)
    return { issue: 'missing' }
  }
}
export async function checkFiles(
  workspace: CodeWorkspace,
  lease: string,
  rows: Guide[],
  assertLive: () => void,
) {
  const issues: IssueMap = Object.create(null)
  for (const row of rows) {
    if (row.kind !== 'file') continue
    const read = await readGuideFile(workspace, lease, row.path, assertLive)
    if (read.issue) issues[row.id] = read.issue
    else if (read.candidate.version !== row.version || read.candidate.text !== row.text)
      issues[row.id] = 'changed'
  }
  assertLive()
  for (const row of rows) {
    if (row.kind === 'file' && fileDraft(workspace, row.path)) issues[row.id] = 'draft'
  }
  return issues
}
