import type { CodeSelection, GitLayer, SourceFile } from './contracts'
import { relativeName } from './files'
import type { CodeWorkspace } from './workspace'

export const MAX_CONTEXT_CHARS = 24_000
export const MAX_CONTEXT_PARTS = 8

export type CodePart = CodeSelection & { kind: 'code'; whole?: boolean }
export type HistoryRevision = { head: string; parent?: string }
export type ChangePart = SourceFile & {
  kind: 'diff'
  origin: GitLayer | 'editor' | 'history'
  revision?: HistoryRevision
}
export type IssuePart = SourceFile & { kind: 'issue'; line: number; column: number; code?: number }
export type ContextPart = CodePart | ChangePart | IssuePart
export const changeNames: Record<ChangePart['origin'], string> = {
  staged: 'Git 已暂存',
  working: 'Git 未暂存',
  untracked: 'Git 未跟踪',
  editor: '编辑器未保存的修改',
  history: 'Git 历史提交',
}
export function changeLabel(part: ChangePart) {
  const rev = part.revision
  if (part.origin !== 'history' || !rev) return changeNames[part.origin]
  return (
    'Git 提交 ' +
    rev.head.slice(0, 12) +
    (rev.parent ? ' · 对照父提交 ' + rev.parent.slice(0, 12) : ' · 初始提交')
  )
}

export const contextLength = (items: ContextPart[]) => items.reduce((n, row) => n + row.text.length, 0)
export const issueLabel = (part: IssuePart) =>
  (part.code ? 'TS' + part.code : '语法检查') + ' · L' + part.line + ':' + part.column
export const lastLine = (part: CodeSelection) =>
  part.toColumn === 1 && part.toLine > part.fromLine ? part.toLine - 1 : part.toLine
export function lineTag(part: CodeSelection) {
  const last = lastLine(part)
  return 'L' + part.fromLine + (last === part.fromLine ? '' : '–' + last)
}

function startsBefore(a: CodeSelection, b: CodeSelection) {
  return a.fromLine < b.toLine || (a.fromLine === b.toLine && a.fromColumn < b.toColumn)
}

export function contextProblem(items: ContextPart[], part: ContextPart): string | undefined {
  if (part.kind === 'diff' && part.origin === 'history') {
    const ref = part.revision
    const oid = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/
    if (
      !ref ||
      !oid.test(ref.head) ||
      (ref.parent !== undefined && (!oid.test(ref.parent) || ref.parent.length !== ref.head.length))
    )
      return '历史提交来源不完整，请重新选择差异。'
  }
  const remaining = MAX_CONTEXT_CHARS - contextLength(items)
  if (part.text.length > remaining)
    return '还可加入 ' + remaining.toLocaleString('zh-CN') + ' 个字符，请缩小范围或移除部分片段。'
  if (!part.text.trim()) return '没有可加入的内容，请选择有代码的范围。'
  for (const item of items) {
    if (part.path !== item.path) continue
    if (part.kind === 'issue') {
      if (
        item.kind === 'issue' &&
        item.line === part.line &&
        item.column === part.column &&
        item.code === part.code &&
        item.text === part.text
      )
        return '这条诊断已在列表中。'
    } else if (part.kind === 'diff') {
      if (
        item.kind === 'diff' &&
        part.origin === item.origin &&
        part.text === item.text &&
        part.revision?.head === item.revision?.head
      )
        return '这段差异已在列表中。'
    } else if (
      item.kind === 'code' &&
      (part.whole || item.whole || (startsBefore(part, item) && startsBefore(item, part)))
    ) {
      return '与已选的 ' + lineTag(item) + ' 重叠，请调整行号或移除原片段。'
    }
  }
  if (items.length >= MAX_CONTEXT_PARTS)
    return '一次最多加入 ' + MAX_CONTEXT_PARTS + ' 段，请移除部分片段。'
}

export function validateContext(items: ContextPart[]) {
  for (const [index, part] of items.entries()) {
    relativeName(part.path)
    const issue = contextProblem(items.slice(0, index), part)
    if (issue) throw new Error(issue)
  }
}

// Index only the file the user explicitly opened. The staged list keeps just the selected text.
export function indexSource(file: SourceFile, dirty: boolean) {
  const { path, text } = file
  // Avoid an entry per newline for generated files on a memory-constrained phone.
  const stride = 256
  const starts = [0]
  let count = 1
  for (let pos = text.indexOf('\n'); pos >= 0; pos = text.indexOf('\n', pos + 1)) {
    if (count % stride === 0) starts.push(pos + 1)
    count++
  }
  function startOf(line: number) {
    const block = Math.floor((line - 1) / stride)
    let offset = starts[block]
    for (let n = block * stride + 1; n < line; n++) offset = text.indexOf('\n', offset) + 1
    return offset
  }
  const lines = (from: number, to: number): CodePart => {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > count)
      throw new Error('请输入 1 到 ' + count + ' 之间的行号，结束行不能小于起始行。')
    const last = startOf(to)
    const end = to === count ? text.length : text.indexOf('\n', last)
    return {
      kind: 'code',
      path,
      dirty,
      whole: from === 1 && to === count,
      text: text.slice(startOf(from), end),
      fromLine: from,
      fromColumn: 1,
      toLine: to,
      toColumn: end - last + 1,
    }
  }
  return { path, count, dirty, length: text.length, lines }
}
export type ContextSource = ReturnType<typeof indexSource>

export async function readContextSource(workspace: CodeWorkspace, lease: string, path: string) {
  workspace.assertCurrent(lease)
  const open = () => workspace.getState().tabs.find((tab) => tab.path === path)
  const file = open() ?? (await workspace.read(path, lease))
  workspace.assertCurrent(lease)
  return indexSource(open() ?? file, workspace.isDirty(path))
}

export function matchesEditor(part: CodePart, file: SourceFile) {
  if (part.whole) return part.text === file.text
  let start = 0
  for (let i = 1; i < part.fromLine; i++) {
    start = file.text.indexOf('\n', start) + 1
    if (!start) return false
  }
  const offset = start + part.fromColumn - 1
  const end = file.text.indexOf('\n', start)
  return (end < 0 || offset <= end) && file.text.startsWith(part.text, offset)
}
