import { create } from 'zustand'
import type { RunEvent } from '../engine'
import { actionLabel } from '../activity/labels'

type Status = {
  round: number
  started: number
  received?: number
  phase: 'waiting' | 'draft' | 'responding' | 'thinking'
  title?: string
  characters?: number
  total?: number
}
export const useLiveRun = create<Map<string, Status>>(() => new Map())

const labels: Record<string, string> = {
  edit_files: '准备项目修改',
  create_files: '生成文件内容',
  compose_svg: '绘制下一层',
  revise_files: '整理文件修订',
  check_office: '准备检查导出文件',
  create_work: '准备作品内容',
  revise_slides: '准备演示修订',
  revise_document: '准备文稿修订',
  revise_workbook: '准备工作簿修订',
  present_files: '准备交付清单',
  read_file: '准备读取文件',
  read_image: '申请查看项目图片',
  read_material: '查阅附件原文',
  search_files: '准备搜索项目',
  code_lookup: '准备查询代码',
  load_tools: '按需加载项目工具',
  check_layout: '准备检查网页布局',
  check_page: '准备复核网页交互',
  list_files: '准备查看目录',
  run_project: '准备运行请求',
  project_tasks: '查看已保存的项目任务',
  run_python_project: '准备项目分析',
  draft_plan: '整理任务计划',
  plan_tasks: '整理待办事项',
  create_board: '准备白板内容',
  create_scene: '准备三维场景',
  create_study_cards: '准备学习卡片',
  find_papers: '准备文献检索',
  ask_user: '整理待确认的问题',
  consult_team: '准备团队分工',
  update_progress: '整理任务清单',
}

export function clearLiveRun(id: string) {
  const previous = useLiveRun.getState()
  if (!previous.has(id)) return
  const next = new Map(previous)
  next.delete(id)
  useLiveRun.setState(next, true)
}

// Keep progress outside the conversation, archive and device snapshots. Only
// the semantic action name and length are observed. No parameter text here.
export function liveEvent(event: RunEvent) {
  const { runId, round } = event
  const previous = useLiveRun.getState()
  const prior = previous.get(runId)
  const now = Date.now()
  const started = prior?.round === round ? prior.started : now
  const set = (value: Status) => useLiveRun.setState(new Map(previous).set(runId, value), true)
  switch (event.type) {
    case 'start':
      set({ phase: 'waiting', round, started: now })
      return
    case 'drafting':
      set({
        phase: 'draft',
        round,
        started,
        received: now,
        title: Object.hasOwn(labels, event.name) ? labels[event.name] : '准备' + actionLabel(event.name),
        characters: event.characters,
        total: event.total,
      })
      return
    case 'reasoning':
      if (
        prior?.round === round &&
        (prior.phase === 'waiting' ||
          (prior.phase === 'thinking' && now - (prior.received ?? started) >= 2000))
      )
        set({ phase: 'thinking', round, started, received: now })
      return
    case 'text':
      if (prior && prior.phase !== 'responding') set({ phase: 'responding', round, started, received: now })
      return
    case 'usage':
    case 'tool':
      clearLiveRun(runId)
  }
}
