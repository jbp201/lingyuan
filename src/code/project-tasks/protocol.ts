import type { ChatEntry, Thread } from '../../core/types'
import type { Tool } from '../../engine/contracts'

export const taskList = 'project_tasks'
export const reviewOnDesktop = '回到原电脑核对 npm 任务。'
// npm always runs at the bound project root. Some clients fill optional
// fields with a blank or the manifest location. Never use path as a cwd.
export function rootTaskPath(path: unknown) {
  return (
    path === undefined ||
    path === '' ||
    path === '.' ||
    path === './' ||
    path === '.\\' ||
    path === 'package.json' ||
    path === './package.json' ||
    path === '.\\package.json'
  )
}
export function npmReview(value?: { name?: string; summary?: string } | null) {
  return (
    value?.name === 'run_project' &&
    typeof value.summary === 'string' &&
    /^npm run(?:\s|$)/i.test(value.summary)
  )
}

export function mayOfferTasks(t: Thread, u: ChatEntry, windowTask = false) {
  return (
    !!t.workspace &&
    /^[0-9a-f]{64}$/i.test(t.workspace.id) &&
    !t.origin &&
    !t.sourceUnavailable &&
    u.role === 'user' &&
    (u.mode === 'plan' || u.mode === 'execute') &&
    !windowTask &&
    !u.windowTask &&
    !u.sentBy &&
    !u.origin &&
    !u.contextForeign &&
    !u.onlyReply &&
    !u.writing &&
    !u.planStep &&
    !u.consultOnly &&
    (!u.web || u.web === 'off') &&
    !u.attachments?.some((f) => f.work || f.analysis || f.sourceVersion)
  )
}

export const taskSchema: Omit<Tool, 'execute'> = {
  name: taskList,
  risk: 'read',
  description:
    '只读根目录已保存的 package.json，列出可复核的测试、类型检查、构建和 lint 名称及前后阶段。不会执行或验证依赖。运行时只用 run_project 的 npm_run 指定单个完整名称，须在本机单次批准。有 nextOffset 才续查。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: { offset: { type: 'integer', minimum: 0 } },
  },
}
