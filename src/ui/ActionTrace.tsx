import { lazy, Suspense, useState } from 'react'
import { Check, ChevronDown, CircleAlert, Clock3, ListChecks, Pause, TimerReset } from 'lucide-react'
import type { AuditEntry } from '../engine'
import type { ChatEntry, Thread } from '../core/types'
import { Spinner } from './primitives'
const FileRecord = lazy(() => import('../code/read-records/FileRecord'))
const PythonRecord = lazy(() =>
  import('../code/python-project/agent/Output').then((m) => ({ default: m.RecordButton })),
)

const names: Record<string, string> = {
  local_time: '读取本地时间',
  list_files: '浏览项目文件',
  search_files: '在项目中查找',
  read_file: '阅读文件',
  check_syntax: '检查代码',
  code_lookup: '查询项目代码',
  check_layout: '检查静态布局',
  edit_files: '修改项目文件',
  git_status: '查看仓库状态',
  git_history: '读取提交历史',
  git_diff: '查看 Git 差异',
  git_index: '更改暂存区',
  git_branch: '管理仓库分支',
  git_commit: '创建本地提交',
  git_worktrees: '查看任务工作树',
  git_worktree: '创建任务工作树',
  git_remotes: '查看本地跟踪记录',
  git_remote: '操作远程分支',
  run_project: '运行项目',
  run_python_project: '运行本机 Python 项目',
  find_papers: '检索文献',
  calculate: '核算数据',
  create_files: '生成源文件',
  revise_files: '修订源文件',
  create_work: '制作文件',
  save_note: '保存笔记',
  project_notes: '查找项目笔记',
  plan_tasks: '安排待办',
  consult_team: '团队分工',
  check_office: '导出检查',
  query_tasks: '查看日程',
  computer_observe: '查看授权窗口',
  computer_act: '操作授权窗口',
  create_board: '制作白板',
  create_study_cards: '制作学习卡片',
  create_scene: '创建三维场景',
  present_files: '核对项目成果',
  ask_user: '确认需求',
  update_progress: '更新进度',
  draft_plan: '拟定计划',
}
const states: Record<AuditEntry['status'], string> = {
  pending: '等待确认',
  running: '进行中',
  success: '完成',
  error: '未完成',
  denied: '已拒绝',
  cancelled: '已停止',
}

function headline(s: AuditEntry) {
  const title = s.summary?.trim()
  if (title && title !== s.name) return title
  return names[s.name] || title || '工具操作'
}

function Step({
  step,
  remote,
  offline,
  entry,
  thread,
}: {
  step: AuditEntry
  remote: boolean
  offline: boolean
  entry: ChatEntry
  thread: Thread
}) {
  const file = step.name === 'search_files' || step.name === 'read_file'
  const [open, toggle] = useState(false)
  const working = step.status === 'pending' || step.status === 'running'
  const Icon =
    step.status === 'success' ? Check : working ? Clock3 : step.status === 'error' ? CircleAlert : Pause
  return (
    <details
      className="tool-call"
      data-state={step.status}
      onToggle={(event) => toggle(event.currentTarget.open)}
    >
      <summary>
        {working && !offline ? <Spinner /> : <Icon size={15} aria-hidden />}
        <span>{headline(step)}</span>
        <small>{working && offline ? '设备离线' : states[step.status]}</small>
        <ChevronDown size={14} />
      </summary>
      {open && (
        <>
          {!file && step.note && <p>{step.note}</p>}
          {remote ? (
            <p className="footnote">操作参数和详细结果仅在原设备上显示。</p>
          ) : file ? (
            <Suspense fallback={<Spinner />}>
              <FileRecord step={step} entry={entry} thread={thread} />
            </Suspense>
          ) : (
            <pre>{step.result || JSON.stringify(step.args, null, 2)}</pre>
          )}
          {!remote &&
            step.name === 'run_python_project' &&
            step.reference?.startsWith('project-python:') && (
              <Suspense fallback={<Spinner />}>
                <PythonRecord entry={entry.id} reference={step.reference} />
              </Suspense>
            )}
        </>
      )}
    </details>
  )
}

export default function ActionTrace({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const visible = entry.steps?.filter((s) =>
    s.name === 'consult_team'
      ? !!thread.origin ||
        s.status === 'denied' ||
        s.status === 'error' ||
        s.status === 'cancelled' ||
        (s.status === 'success' && !s.reference)
      : !['ask_user', 'draft_plan', 'update_progress'].includes(s.name) || s.status === 'error',
  )
  if (!visible?.length) return null
  if (visible.length === 1)
    return (
      <div className="ly-action-trace ly-single-step">
        <Step
          step={visible[0]}
          entry={entry}
          thread={thread}
          key={visible[0].id}
          remote={!!thread.origin}
          offline={!!thread.sourceUnavailable}
        />
      </div>
    )
  const working = visible.find((s) => s.status === 'running' || s.status === 'pending')
  const complete = visible.filter((s) => s.status === 'success').length
  const problems = visible.length - complete - (working ? 1 : 0)
  const recovered =
    problems > 0 &&
    (entry.artifacts?.length || entry.outputs?.length) &&
    visible.every(
      (step, i) =>
        step.status === 'success' ||
        (step.status === 'error' &&
          [
            'create_work',
            'create_files',
            'revise_document',
            'revise_slides',
            'revise_workbook',
            'revise_files',
          ].includes(step.name) &&
          visible
            .slice(i + 1)
            .some(
              (v) => v.name === step.name && v.status === 'success' && v.args?.kind === step.args?.kind,
            )),
    )
  const label = working
    ? headline(working)
    : recovered
      ? '已生成文件 · 此前有 ' + problems + ' 次尝试未成功'
      : problems
        ? '完成 ' + complete + ' 步，另有 ' + problems + ' 步未完成'
        : '已完成 ' + complete + ' 步'
  const Icon = working ? TimerReset : problems && !recovered ? CircleAlert : ListChecks
  return (
    <details
      className="ly-action-trace"
      data-state={working ? 'active' : problems && !recovered ? 'review' : 'done'}
    >
      <summary aria-label={'查看操作记录 · ' + label}>
        {working && !thread.sourceUnavailable ? <Spinner /> : <Icon size={16} />}
        <span>{label}</span>
        {working && <small>{thread.sourceUnavailable ? '设备离线' : states[working.status]}</small>}
        <ChevronDown size={15} />
      </summary>
      <div className="ly-action-history">
        {visible.map((step) => (
          <Step
            step={step}
            entry={entry}
            thread={thread}
            key={step.id}
            remote={!!thread.origin}
            offline={!!thread.sourceUnavailable}
          />
        ))}
      </div>
    </details>
  )
}
