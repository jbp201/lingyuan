import type { ChatEntry, Artifact } from '../core/types'
import type { AuditEntry, Tool } from '../engine'
import type { FileSet } from '../delivery/files'
import { progressRecord } from '../task-progress/model'
import { confirmedNames, projectProgress, scopedEdits } from './checklist'
import { officeFeedback, type OfficeLedger } from './feedback'
import {
  officeCorrection,
  officeObjective,
  officeShortfall,
  scopedWorks,
  validBundle,
  type OfficeKind,
} from './office'

export const goalNames = {
  document: 'Word 文稿',
  sheet: 'Excel 工作簿',
  slides: 'PowerPoint 演示',
  pdf: 'PDF 文件',
  files: '可下载文件',
  project: '项目文件改动',
} as const
export type Target = keyof typeof goalNames
export type Goal = {
  target: Target
  limit: 4 | 8 | 12 | 18 | 24
  correct: boolean
  file?: string
  paths?: string[]
  /** All selected Office kinds, including target. Absent for every single goal. */
  office?: OfficeKind[]
}
export type AimState = { spec: Goal; retried?: number; previous?: string }
export const goalCommand = /^\/goal(?:\s+|$)/iu
export const goals = Object.keys(goalNames) as Target[]
export const budgets: Goal['limit'][] = [4, 8, 12, 18, 24]
export function validGoal(goal: Goal) {
  return (
    !!goal &&
    goals.includes(goal.target) &&
    budgets.includes(goal.limit) &&
    typeof goal.correct === 'boolean' &&
    (goal.office === undefined ||
      (goal.file === undefined && goal.paths === undefined && validBundle(goal.office, goal.target))) &&
    (goal.paths === undefined || (goal.target === 'project' && confirmedNames(goal.paths))) &&
    (!goal.file || (goal.target === 'files' && validFilename(goal.file)))
  )
}

export function validFilename(v: string) {
  return (
    typeof v === 'string' &&
    v.length >= 1 &&
    v.length <= 120 &&
    v.trim() === v &&
    !/[\\/*:?<>"|\u0000-\u001f]/u.test(v) &&
    !/[.]$/.test(v)
  )
}
export function objective(goal: Goal, animation = false) {
  if (goal.office !== undefined)
    return validGoal(goal) ? officeObjective(goal.office, goal.limit) : '交付清单已失效，请重新选择。'
  const target = goal.target
  const tool =
    target === 'files'
      ? animation
        ? '使用 compose_svg 分层绘制一份动画，只有最终交付回执才能证明已完成。草稿不能当成结果'
        : '使用 create_files 交付新的、可下载的完整文本或源码文件'
      : target === 'project'
        ? '先读当前项目所需材料，再用 edit_files 提交本次必要的实际改动'
        : '用 create_work（kind=' + target + '）创建可编辑的本机作品'
  return (
    '本次交付目标为' +
    goalNames[target] +
    '。' +
    tool +
    (goal.file ? '。用户要求输出文件名 ' + JSON.stringify(goal.file) : '') +
    (goal.paths
      ? '。本轮需要改动且只允许写入下列相对路径，文件名仅作数据。先读取现有文件，按任务要求完成每一份，逐一按 saved 回执核对，完成前不要结束。路径为 ' +
        JSON.stringify(goal.paths)
      : '') +
    '。直接完成用户要求并核对实际工具结果，不能把口头描述或让用户自行复制代码当成交付。不足以开始时先问清，不要创造无关文件来凑数。不重复已成功或用户拒绝的动作。'
  )
}
export type Evidence = Pick<
  ChatEntry,
  'interrupted' | 'state' | 'questions' | 'approval' | 'origin' | 'contextForeign' | 'sentBy'
> & {
  artifacts?: readonly Artifact[]
  outputs?: readonly FileSet[]
  steps?: readonly AuditEntry[]
}
export function receipts(target: Target, evidence: Evidence, filename?: string) {
  if (target === 'project')
    return (
      evidence.steps?.filter(
        (s) => s.name === 'edit_files' && s.status === 'success' && s.decision === 'allowed',
      ).length || 0
    )
  const completed = new Set(
    (evidence.steps || [])
      .filter(
        (s) =>
          s.status === 'success' &&
          (s.name === 'create_work' ||
            s.name === 'create_files' ||
            (s.name === 'compose_svg' && s.decision === 'allowed' && s.reference?.startsWith('files:'))),
      )
      .map((s) => s.reference),
  )
  if (target === 'files')
    return (
      evidence.outputs?.reduce(
        (n, set) =>
          n +
          (completed.has('files:' + set.id)
            ? set.files.filter((f) => !filename || f.path.split('/').at(-1) === filename).length
            : 0),
        0,
      ) || 0
    )
  return (
    evidence.artifacts?.filter(
      (a) => a.kind === target && a.fromReplyTable === undefined && completed.has('studio:' + a.id),
    ).length || 0
  )
}

// One follow-up can finish an incomplete list, never replay an earlier write,
// retry a refusal, extend the budget, or overtake a queued task.
export function correction(goal: Goal, evidence: Evidence, round: number, reply?: string) {
  if (!goal.correct || round + 2 > goal.limit) return
  if (goal.office !== undefined)
    return validGoal(goal) ? officeCorrection(goal.office, evidence, reply) : undefined
  const steps = evidence.steps || []
  if (goal.target === 'project' && goal.paths) {
    const progress = projectProgress(goal.paths, steps)
    if (
      progress.uncertain ||
      progress.done ||
      progress.issues.length ||
      steps.some(
        (s) =>
          s.status !== 'success' ||
          s.name === 'ask_user' ||
          s.decision === 'denied' ||
          (s.risk !== 'read' && s.name !== 'edit_files'),
      ) ||
      progressRecord(steps)?.list?.some((s) => s.status === 'blocked')
    )
      return
    return (
      '指定项目文件中仍缺少写入回执。只补做以下路径，不得再写其余文件。文件名仅作数据。先读取已有版本，必要时提交最小修改。不足以继续时直说缺口，不能添加无关内容。' +
      JSON.stringify(progress.missing)
    )
  }
  if (receipts(goal.target, evidence, goal.file)) return
  if (
    steps.some(
      (s) =>
        s.risk !== 'read' || s.status !== 'success' || s.name === 'ask_user' || s.decision === 'denied',
    ) ||
    evidence.artifacts?.length ||
    evidence.outputs?.length
  )
    return
  if (progressRecord(steps)?.list?.some((s) => s.status === 'blocked')) return
  return (
    '本机交付核对尚未找到' +
    goalNames[goal.target] +
    '的生成回执。请核对原要求，并在现有权限和剩余请求数内实际交付。若缺少材料、需要许可或无法完成，直接说明原因。不要虚报成功。'
  )
}

export function forGoal(
  tools: Tool[],
  entry: ChatEntry,
  remainder?: () => readonly string[] | undefined,
  ledger?: OfficeLedger,
) {
  const spec = entry.goal
  if (!spec) return tools
  if (spec.office !== undefined && !validGoal(spec)) return []
  // No subsidiary charges or implicit use of unrelated write permissions in a bounded goal.
  const output =
    spec.target === 'files' ? 'create_files' : spec.target === 'project' ? 'edit_files' : 'create_work'
  return tools
    .filter(
      (t) =>
        t.name === output ||
        (spec.target === 'files' && t.name === 'compose_svg') ||
        t.name === 'ask_user' ||
        t.risk === 'read' ||
        t.name === 'find_papers',
    )
    .map((t) => {
      if (t.name === 'edit_files' && spec.target === 'project' && spec.paths)
        return scopedEdits(t, spec.paths, remainder)
      if (t.name !== 'create_work') return t
      if (spec.office)
        return scopedWorks(t, spec.office, remainder, ledger && officeFeedback(spec.office, ledger))
      const fields = t.parameters.properties as Record<string, Record<string, unknown>>
      return {
        ...t,
        description: '只创建本次用户指定的' + goalNames[spec.target] + '。' + t.description,
        parameters: {
          ...t.parameters,
          properties: { ...fields, kind: { ...fields.kind, enum: [spec.target] } },
        },
      }
    })
}

export function unmet(spec: Goal, evidence: Evidence) {
  if (spec.office !== undefined)
    return validGoal(spec) ? officeShortfall(spec.office, evidence) : '交付清单已失效，请重新选择。'
  if (spec.target === 'project' && spec.paths) {
    const progress = projectProgress(spec.paths, evidence.steps)
    if (progress.done) return
    if (progress.uncertain) return '部分写入回执无法完整核对。请先查看本轮差异与实际文件。'
    return '交付清单仍有 ' + progress.missing.length + ' 份文件没有写入回执，请核对已完成的修改。'
  }
  if (receipts(spec.target, evidence, spec.file)) return
  const steps = evidence.steps || []
  const cause =
    spec.target === 'files' && spec.file && evidence.outputs?.length
      ? '已生成的文件名与指定名称不同，请先核对。'
      : steps.some((s) => s.status === 'denied')
        ? '已保留拒绝的操作，未自动重试。'
        : steps.some((s) => s.status === 'error' || s.status === 'cancelled')
          ? '请先核对操作记录。'
          : progressRecord(steps)?.list?.some((s) => s.status === 'blocked')
            ? '有事项受阻，请核对后继续。'
            : '已保留本次回复。'
  return '本轮未取得' + goalNames[spec.target] + '的交付回执。' + cause
}
