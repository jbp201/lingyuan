import type { Approval, ChatEntry } from '../core/types'
import type { AuditEntry } from '../engine'
import { actionLabel, displayStep, localReadLabel, states } from '../activity/labels'
import { maskText } from '../shared/credential-preview'
import { mcpOperation } from '../mcp/names'

const formats = new Map([
  ['document', 'Word 文稿'],
  ['sheet', 'Excel 工作簿'],
  ['slides', 'PPT 演示'],
  ['pdf', 'PDF 文件'],
])

// A tool name or untrusted argument is never an approval scope.
export function approvalTitle(a: Pick<Approval, 'name' | 'risk'>) {
  if (mcpOperation(a.name)) return '确认调用外部工具'
  if (a.risk === 'command') return '确认运行命令'
  if (a.risk === 'external')
    return a.name === 'find_papers' ? '确认向 Crossref 发送检索内容' : '确认访问外部服务'
  if (a.risk === 'read') return '确认提供以下内容'
  switch (a.name) {
    case 'create_work':
      return '确认新建作品'
    case 'create_files':
      return '确认生成可下载文件'
    case 'compose_svg':
      return '确认绘制这一层'
    case 'edit_files':
      return '确认修改项目文件'
    case 'revise_document':
    case 'revise_slides':
    case 'revise_workbook':
    case 'revise_files':
      return '确认生成修订副本'
    case 'save_note':
      return '确认保存笔记'
    case 'plan_tasks':
      return '确认更改本机日程'
    case 'create_board':
      return '确认新建白板'
    case 'create_study_cards':
      return '确认创建学习卡组'
    case 'create_scene':
      return '确认创建三维场景'
    case 'draft_plan':
      return '确认任务计划'
    default:
      return '确认修改'
  }
}

export const unfinished = (s: AuditEntry) => s.status === 'running' || s.status === 'pending'
export const problemStep = (s: AuditEntry) =>
  s.status === 'error' || s.status === 'denied' || s.status === 'cancelled'
export const firstProblem = (entry: ChatEntry) =>
  entry.steps?.findIndex(
    (s) =>
      displayStep(s, false) &&
      (problemStep(s) || (unfinished(s) && entry.state !== 'running' && entry.state !== 'review')),
  ) ?? -1

export function stepState(step: AuditEntry, active: boolean, offline: boolean) {
  if (unfinished(step) && offline) return '设备离线'
  if (step.interrupted === 'pending' || (step.status === 'pending' && !active)) return '未确认'
  if (step.interrupted === 'running' || (step.status === 'running' && !active)) return '结果待核对'
  if (step.status === 'success' && step.name === 'compose_svg' && step.reference?.startsWith('drawing:'))
    return '已提交图层'
  return states[step.status]
}

export function headline(step: AuditEntry, remote: boolean) {
  const read = !remote && localReadLabel(step)
  if (read) return read
  const title = step.summary?.trim()
  if (title && title !== step.name) return title
  if (!remote && step.name === 'create_work' && typeof step.args?.kind === 'string') {
    const format = formats.get(step.args.kind)
    if (format) return '制作 ' + format
  }
  return actionLabel(step.name)
}

/** A later completed *draft*, or another Office format, cannot prove that
 * a failed file operation produced an actual attachment. */
export function delivered(step: AuditEntry, entry: ChatEntry) {
  if (step.status !== 'success' || step.risk !== 'write' || step.decision !== 'allowed' || !step.reference)
    return false
  if (['create_files', 'revise_files', 'compose_svg'].includes(step.name))
    return !!entry.outputs?.some((set) => set.files.length && step.reference === 'files:' + set.id)
  if (!['create_work', 'revise_document', 'revise_slides', 'revise_workbook'].includes(step.name))
    return false
  return !!entry.artifacts?.some(
    (a) =>
      a.fromReplyTable === undefined &&
      step.reference === 'studio:' + a.id &&
      (step.name !== 'create_work' || step.args?.kind === a.kind),
  )
}

function sameTarget(first: AuditEntry, later: AuditEntry) {
  if (first.name !== later.name) return false
  const matches = (key: string) =>
    typeof first.args?.[key] === 'string' && !!first.args[key] && first.args[key] === later.args?.[key]
  if (first.name === 'create_work') return matches('kind') && matches('title')
  if (first.name === 'compose_svg') return matches('layer')
  if (first.name === 'create_files' || first.name === 'revise_files') {
    const a = first.args?.files,
      b = later.args?.files
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length > 0 &&
      a.length === b.length &&
      a.every((file, i) => typeof file?.path === 'string' && file.path === b[i]?.path)
    )
  }
  return matches('source')
}

export function retryDelivered(visible: readonly AuditEntry[], entry: ChatEntry) {
  return (
    entry.state === 'done' &&
    !entry.interrupted &&
    visible.some(problemStep) &&
    visible.every(
      (step, i) =>
        step.status === 'success' ||
        (step.status === 'error' &&
          visible.slice(i + 1).some((later) => sameTarget(step, later) && delivered(later, entry))),
    )
  )
}

export function traceLabel(steps: readonly AuditEntry[], active: boolean) {
  let ok = 0,
    denied = 0,
    stopped = 0,
    error = 0,
    unknown = 0
  for (const s of steps) {
    if (s.status === 'success') ok++
    else if (s.status === 'denied') denied++
    else if (s.interrupted || (unfinished(s) && !active)) unknown++
    else if (s.status === 'cancelled') stopped++
    else if (s.status === 'error') error++
  }
  return [
    ok && '已完成 ' + ok + ' 步',
    error && error + ' 步出错',
    denied && '已拒绝 ' + denied + ' 步',
    stopped && '已停止 ' + stopped + ' 步',
    unknown && unknown + ' 步待核对',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function stepHint(step: AuditEntry, entry: ChatEntry) {
  if (step.status === 'denied') return '这一步未获允许，没有执行。'
  const inactive = entry.state !== 'running' && entry.state !== 'review'
  if (step.interrupted === 'pending' || (inactive && step.status === 'pending'))
    return '中断前未收到确认，原请求已关闭。'
  if (
    step.interrupted === 'running' ||
    (inactive && step.status === 'running') ||
    (step.status === 'cancelled' && step.decision === 'allowed')
  )
    return '已停止等待。请先核对实际结果，避免重复操作。'
  if (step.status === 'pending') return '等待确认，尚未执行。'
  if (step.status === 'running') return '正在执行，尚未收到结果。'
  if (step.status === 'cancelled') return '这一步已停止。'
  if (delivered(step, entry)) return '已生成文件，可在本条回复的文件卡片查看。'
  if (step.name === 'check_office' && step.result) {
    const first = step.result.split('\n', 1)[0]
    if (/^(?:PPTX|XLSX|DOCX) 本机核查。/u.test(first)) return maskText(first)
  }
  if (
    step.status === 'success' &&
    (step.name === 'find_papers' || step.name === 'project_notes') &&
    step.result
  ) {
    try {
      const rows: unknown = JSON.parse(step.result)
      if (Array.isArray(rows) && rows.every((item) => typeof item?.title === 'string'))
        return step.name === 'find_papers'
          ? '检索返回 ' + rows.length + ' 条题录。'
          : '检索返回 ' + rows.length + ' 条笔记摘要。'
    } catch {
      // A truncated record cannot establish a count.
    }
  }
  if (step.status === 'error') {
    const line = step.result?.trim().split(/\r?\n/u, 1)[0]?.trim()
    if (
      line &&
      line.length <= 160 &&
      /[\u4e00-\u9fff]/u.test(line) &&
      !/^[\[{<]|https?:\/\/|Traceback/iu.test(line)
    )
      return maskText(line)
    return step.decision === 'allowed'
      ? '已获允许，但没有成功回执。请核对操作结果。'
      : step.result
        ? '这一步未完成，请展开查看原因。'
        : '这一步未完成，没有收到错误详情。'
  }
  return ''
}
