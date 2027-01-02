import type { AuditEntry } from '../engine'
import { maskText } from '../shared/credential-preview'
import { readPrefix } from '../code/read-records/reference'
export const names: Record<string, string> = {
  local_time: '读取本地时间',
  list_files: '浏览项目文件',
  search_files: '在项目中查找',
  read_file: '阅读文件',
  read_material: '查阅材料片段',
  read_image: '查看项目图片',
  load_tools: '准备工具组',
  compose_svg: '绘制动画图层',
  check_syntax: '检查代码',
  code_lookup: '查询项目代码',
  check_layout: '检查静态布局',
  check_page: '复核网页交互',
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
  project_tasks: '列出项目任务',
  run_python_project: '运行本机 Python 项目',
  analyze_table: '分析表格',
  find_papers: '检索文献',
  calculate: '核算数据',
  create_files: '生成源文件',
  revise_files: '修订源文件',
  create_work: '制作文件',
  revise_document: '修订 Word 文稿',
  revise_slides: '修订演示文稿',
  revise_workbook: '修订 Excel 工作簿',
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
  load_skill: '读取补充技能',
  search_project_chats: '查找项目对话',
  update_progress: '更新进度',
  draft_plan: '拟定计划',
}
export const states: Record<AuditEntry['status'], string> = {
  pending: '等待确认',
  running: '进行中',
  success: '完成',
  error: '未完成',
  denied: '已拒绝',
  cancelled: '已停止',
}

export function actionLabel(name: string) {
  if (name.startsWith('mcp__')) return '调用外部工具'
  return Object.hasOwn(names, name) ? names[name] : '工具操作'
}
// This caption is local to the reading UI. Do not add source paths to
// model feedback, paired task summaries or the exported timing report.
export function localReadLabel(step: AuditEntry) {
  if (step.name !== 'read_file' || step.status !== 'success' || !step.reference?.startsWith(readPrefix))
    return
  const path = step.args?.path
  if (typeof path !== 'string' || !path) return
  const parts = path.replaceAll('\\', '/').split('/')
  const name = maskText(parts.slice(-2).join('/')).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
  if (!name) return
  const file = name.length > 84 ? '…' + name.slice(-82) : name
  const line = step.args?.startLine
  return '读取 ' + file + (typeof line === 'number' && line > 1 ? ' · 从第 ' + line + ' 行' : '')
}
export const displayStep = (s: AuditEntry, remote: boolean) =>
  s.name === 'consult_team'
    ? remote ||
      s.status === 'denied' ||
      s.status === 'error' ||
      s.status === 'cancelled' ||
      (s.status === 'success' && !s.reference)
    : !['ask_user', 'draft_plan', 'update_progress'].includes(s.name) || s.status === 'error'
