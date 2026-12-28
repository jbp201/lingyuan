import type { Mode } from '../engine'
import type { CodeSelection } from './contracts'
import type { Issue } from './syntax'
import { languageName } from './syntax'
import { dirty, type CodeWorkspace } from './workspace'

export type AskContext = (prompt: string, mode: Mode, selection?: CodeSelection) => void
export type Intent = 'attach' | 'explain' | 'diagnose' | 'fix' | 'implement'
export interface Target {
  intent: Intent
  description?: string
  issue?: Issue
  includeCode?: boolean
}
const instructions: Record<Intent, [Mode, string]> = {
  attach: ['chat', '请查看下面的代码。'],
  explain: [
    'chat',
    '解释这段代码的输入、输出和协作关系，沿一条真实调用路径说明关键逻辑，给出能核对的文件位置。',
  ],
  diagnose: [
    'plan',
    '根据现有证据定位问题。先列复现条件，再只读核对相关实现，说明首个出错位置、可能原因和最小验证步骤。',
  ],
  fix: [
    'execute',
    '核对诊断是否仍能复现，检查关联定义和调用，再给出最小修复。写入前展示差异，命令需单独确认。',
  ],
  implement: [
    'execute',
    '根据以下需求实现界面。先检查项目现状和组件规范，保持原有功能，兼顾桌面与触控。修改和命令需分别确认。',
  ],
}
export function locationText(selection: CodeSelection) {
  const { fromLine, fromColumn, toLine, toColumn } = selection
  const last = toColumn === 1 && toLine > fromLine ? toLine - 1 : toLine
  const tag = fromLine === last ? 'L' + fromLine : 'L' + fromLine + '-' + last
  return (
    selection.path + '#' + tag + ' (' + fromLine + ':' + fromColumn + '–' + toLine + ':' + toColumn + ')'
  )
}
export function contextFor(workspace: CodeWorkspace, target: Target) {
  const project = workspace.project
  if (!project) throw new Error('请选择代码项目。')
  const file = workspace.active
  const range = workspace.codeSelection
  const { intent, description, issue } = target
  const [mode, task] = instructions[intent]
  let selection: CodeSelection | undefined
  if (file && target.includeCode !== false) {
    if (issue?.path && file.path !== issue.path) throw new Error('当前文件已改变，请重新定位诊断。')
    if (!issue && range?.text.trim()) {
      if (range.text.length > 24000) throw new Error('选区过长，请缩短到 24,000 个字符以内。')
      selection = range
    } else {
      const lines = file.text.split('\n')
      const focus = Math.max(1, Math.min(lines.length, issue?.line ?? range?.fromLine ?? 1))
      const nearby = !!issue || file.text.length > 24000
      let start = nearby ? Math.max(1, focus - 18) : 1
      let end = nearby ? Math.min(lines.length, focus + 18) : lines.length
      let text = lines.slice(start - 1, end).join('\n')
      while (text.length > 24000 && start < end) {
        if (focus - start > end - focus) start++
        else end--
        text = lines.slice(start - 1, end).join('\n')
      }
      if (text.length > 24000) throw new Error('当前行太长，请选中要讨论的代码片段。')
      selection = {
        path: file.path,
        text,
        dirty: dirty(file),
        fromLine: start,
        fromColumn: 1,
        toLine: end,
        toColumn: lines[end - 1].length + 1,
      }
    }
  }
  const parts = [task, '项目「' + project.name + '」']
  if (description?.trim()) parts.push('具体需求\n' + description.trim())
  if (issue)
    parts.push(
      '诊断位置 ' +
        (issue.path ?? file?.path) +
        ' ' +
        issue.line +
        ':' +
        issue.column +
        ' · ' +
        (issue.code ? 'TS' + issue.code + ' ' : '') +
        issue.message,
    )
  if (selection) {
    const fence = '~'.repeat(
      Math.max(3, ...Array.from(selection.text.matchAll(/~+/g), (m) => m[0].length + 1)),
    )
    parts.push('代码位置 ' + locationText(selection))
    if (selection.dirty) parts.push('这段内容包含编辑器里的未保存修改。磁盘版本可能不同，请勿覆盖草稿。')
    parts.push(fence + languageName(selection.path) + '\n' + selection.text + '\n' + fence)
  } else if (file) parts.push('当前文件 ' + file.path)
  return { prompt: parts.join('\n\n'), mode, selection }
}
