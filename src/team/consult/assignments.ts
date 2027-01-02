import { maskText, sensitiveParts } from '../../shared/credential-preview'
import type { TeamMember } from '../contracts'
import { commonLimit, taskLimit } from './contract'

/** Positional input is accepted exactly once, for the proposed preset.
 * After that the local, stable member ID owns its text, even across edits. */
export function suggestedTasks(members: TeamMember[], count: number | undefined, tasks: unknown) {
  const result = new Map<string, string>()
  if (tasks === undefined) return result
  if (
    !Array.isArray(tasks) ||
    tasks.length < 2 ||
    tasks.length > Math.min(4, members.length) ||
    (count !== undefined && tasks.length !== count)
  )
    throw Error('本次分工需按团队顺序逐人填写，条数须与人数一致。只答共同问题的成员请填空字符串。')
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]
    if (typeof task !== 'string' || task.length > taskLimit)
      throw Error('每人的本次分工须为不超过 600 字符的文字。')
    result.set(members[i].id, maskText(task.trim().replace(/\r\n?/g, '\n')))
  }
  return result
}

/** One user message. No task can become a system instruction or grant. */
export function memberPrompt(prompt: string, assignment: string, role?: string) {
  if (!prompt.trim() || prompt.length > commonLimit) throw Error('共同问题需要 1 至 5,000 个字符。')
  if (sensitiveParts(prompt).length) throw Error('共同问题中可能有凭据，请删除后再确认。')
  if (assignment === '') return prompt
  const task = role ? '「' + role + '」的本次分工' : '本次分工'
  if (typeof assignment !== 'string' || assignment.length > taskLimit) throw Error(task + '最多 600 字符。')
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(assignment))
    throw Error(task + '含隐藏控制符，请改为普通文字。')
  if (sensitiveParts(assignment).length) throw Error(task + '中可能有凭据，请删除后再确认。')
  const text = prompt + '\n\n【本次分工】\n' + assignment
  if (text.length > commonLimit)
    throw Error('请缩短共同问题或' + task + '，每人合计最多 5,000 字符（含分工标题）。')
  return text
}
