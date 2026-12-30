import {
  BookOpen,
  FileText,
  FileSpreadsheet,
  Presentation,
  Calculator,
  QrCode,
  TextCursorInput,
  ScanText,
  Columns2,
  AppWindow,
} from 'lucide-react'
import { go, openStudio, scope, warn } from '../core/app'
import type { HomeMode, Layout, PageId } from '../core/types'
import { extras, pages, sidebarIds } from './navigation'
import type { Glyph } from './primitives'
export const toolIds = [...sidebarIds, ...extras].filter((k) => !['home', 'tasks'].includes(k))
const mobileText: Partial<Record<PageId, string>> = {
  home: '对话',
  tasks: '任务',
  settings: '我的',
  studio: '办公',
  planner: '日程',
  spaces: '项目',
  knowledge: '知识',
  team: '团队',
  library: '笔记',
  skills: '技能',
  workflow: '流程',
  tools: '工具',
  creative: '创作',
  python: '数据',
  board: '白板',
  scan: '扫描',
  listen: '录音',
  study: '复习',
  assemble: '组卷',
  bilingual: '精读',
  transfer: '打包',
  organize: '整理',
  models: '模型',
  usage: '用量',
  link: '接力',
}
export const tabLabel = (key: PageId) => mobileText[key] || pages[key][0]
const descriptions: Partial<Record<PageId, [string, string]>> = {
  studio: ['文稿、表格和演示', 'blue'],
  planner: ['日历、计划和清单', 'rose'],
  spaces: ['关联资料和目标', 'indigo'],
  knowledge: ['精读与证据回查', 'teal'],
  team: ['多名助手共同评审', 'violet'],
  library: ['记录灵感与摘录', 'amber'],
  skills: ['选择专业助手', 'indigo'],
  workflow: ['串联多步任务', 'blue'],
  tools: ['全部实用工具', 'indigo'],
  creative: ['建模、材质与导出', 'violet'],
  python: ['本机分析与绘图', 'teal'],
  board: ['导图与项目排期', 'amber'],
  scan: ['校正、遮挡与识字', 'teal'],
  listen: ['离线转写、校对与字幕', 'violet'],
  study: ['引用原文、制卡与复习', 'teal'],
  assemble: ['合并、拆分与调整页序', 'rose'],
  bilingual: ['段落对照与术语表', 'teal'],
  transfer: ['交付或恢复作品', 'blue'],
  organize: ['归类、改名与去重', 'amber'],
  samples: ['论文与办公样例', 'indigo'],
  models: ['选择分组和令牌', 'violet'],
  usage: ['费用、预算和回执', 'teal'],
  link: ['手机与电脑同步', 'amber'],
  code: ['编辑与运行项目', 'teal'],
}
export type Shortcut = {
  key: string
  title: string
  desc: string
  icon: Glyph
  tone: string
  open: () => void
}
async function research() {
  const owner = scope()
  const { listStudioItems } = await import('../studio/library')
  const items = await listStudioItems(owner)
  if (owner !== scope()) return
  const last = items.filter((m) => m.kind === 'research').sort((a, b) => b.updatedAt - a.updatedAt)[0]
  openStudio({ kind: 'research', itemId: last?.id, title: last?.title || '文献笔记' })
}
export const shortcuts: Shortcut[] = [
  {
    key: 'papers',
    title: '研究文献',
    desc: '检索、精读与引用',
    icon: BookOpen,
    tone: 'indigo',
    open: () => void research().catch(warn),
  },
  {
    key: 'word',
    title: '新建文稿',
    desc: '论文或工作简报',
    icon: FileText,
    tone: 'blue',
    open: () => openStudio({ kind: 'document' }),
  },
  {
    key: 'excel',
    title: '新建表格',
    desc: '项目数据和统计',
    icon: FileSpreadsheet,
    tone: 'green',
    open: () => openStudio({ kind: 'sheet' }),
  },
  {
    key: 'ppt',
    title: '新建演示',
    desc: '答辩与工作汇报',
    icon: Presentation,
    tone: 'rose',
    open: () => openStudio({ kind: 'slides' }),
  },
  ...toolIds.map((key): Shortcut => ({
    key,
    title: key === 'studio' ? '写作办公' : key === 'code' ? '编写代码' : pages[key][0],
    desc: descriptions[key]?.[0] ?? '',
    tone: descriptions[key]?.[1] ?? 'indigo',
    icon: pages[key][1],
    open: () => go(key),
  })),
  ...(
    [
      ['math', '本机核算', '算式、比例与合计', Calculator, 'teal'],
      ['qr', '制作二维码', '本机生成并保存 PNG', QrCode, 'violet'],
      ['text', '文字整理', '字数、去重和空白', TextCursorInput, 'blue'],
      ['ocr', '图片识字', '提取图中文字', ScanText, 'green'],
      ['compare', '文字对照', '文字差异、两版 PDF 对照', Columns2, 'rose'],
      ['personal', '我的小工具', '直接使用保存的离线网页', AppWindow, 'teal'],
    ] as const
  ).map(([key, title, desc, icon, tone]) => ({
    key,
    title,
    desc,
    icon,
    tone,
    open: () => go('tools', { currentTool: key }),
  })),
]
export const shortcut = (key: string) => shortcuts.find((s) => s.key === key)
type Preset = {
  name: string
  note: string
  quick: string[]
  side: PageId[]
  tabs: PageId[]
  roles: string[]
}
export const modes: Record<HomeMode, Preset> = {
  daily: {
    name: '综合',
    note: '从一个想法开始，或把手头的材料交给灵元。',
    quick: ['papers', 'studio', 'code', 'link'],
    side: ['spaces', 'studio', 'code', 'skills'],
    tabs: ['tools'],
    roles: ['research-team', 'office-clerk', 'statistics', 'full-stack', 'slides'],
  },
  research: {
    name: '科研',
    note: '从文献、研究问题或一组数据开始。',
    quick: ['papers', 'knowledge', 'python', 'word'],
    side: ['studio', 'knowledge', 'team', 'python', 'planner', 'library', 'link'],
    tabs: ['knowledge', 'studio'],
    roles: ['research-team', 'evidence', 'academic', 'statistics', 'defense'],
  },
  office: {
    name: '办公',
    note: '起草文稿、整理会议，或从表格生成汇报。',
    quick: ['word', 'excel', 'ppt', 'organize'],
    side: ['studio', 'planner', 'organize', 'scan', 'workflow', 'spaces', 'link'],
    tabs: ['studio', 'planner'],
    roles: ['office-clerk', 'meeting', 'minutes-mail', 'spreadsheet', 'slides'],
  },
  coding: {
    name: '开发',
    note: '打开代码项目，或先和灵元讨论实现方案。',
    quick: ['code', 'python', 'board', 'link'],
    side: ['code', 'spaces', 'team', 'python', 'board', 'models', 'link'],
    tabs: ['code', 'link'],
    roles: ['full-stack', 'debug', 'architecture', 'ui', 'product'],
  },
  campus: {
    name: '学习',
    note: '从课堂录音、讲义或一道没想通的问题开始。',
    quick: ['listen', 'study', 'library', 'bilingual'],
    side: ['study', 'listen', 'library', 'planner', 'studio', 'knowledge', 'link'],
    tabs: ['study', 'listen'],
    roles: ['tutor', '_ly_card-coach', '_ly_oral-exam', 'calendar-study', 'translate'],
  },
  design: {
    name: '创作',
    note: '从场景、分镜或一张草图出发，逐步构思作品。',
    quick: ['creative', 'board', 'ppt', 'scan'],
    side: ['creative', 'board', 'studio', 'team', 'skills', 'planner', 'link'],
    tabs: ['creative', 'board'],
    roles: ['game-modeler', 'scene', 'ui', 'writer', 'slides'],
  },
}
export const preset = (key: HomeMode): Layout => {
  const m = modes[key]
  return {
    preset: key,
    quick: [...m.quick],
    side: [...m.side],
    tabs: [...m.tabs],
    showAgenda: true,
    showRecent: true,
  }
}
export const defaultLayout = preset('daily')
export const promptNames: Record<string, string> = {
  tutor: '讲懂概念',
  '_ly_card-coach': '制作复习卡',
  '_ly_oral-exam': '模拟口试',
  'calendar-study': '安排复习',
  translate: '精读翻译',
  'research-team': '研究课题',
  'office-clerk': '起草文档',
  statistics: '分析数据',
  'full-stack': '开发应用',
  slides: '制作演示',
  evidence: '核对证据',
  academic: '论文润色',
  defense: '准备答辩',
  meeting: '整理会议',
  'minutes-mail': '起草邮件',
  spreadsheet: '整理表格',
  debug: '排查问题',
  architecture: '系统设计',
  ui: '界面设计',
  product: '拆解需求',
  'game-modeler': '游戏建模',
  scene: '分镜设计',
  writer: '协助写作',
}
export const starters: Record<string, string> = {
  'research-team': '请把我的研究方向拆成可验证的问题、文献检索计划和时间表。研究方向是',
  'office-clerk': '请把以下要点整理为工作简报，未确定的事项单独列出。',
  statistics: '请检查这组数据的质量和适用的分析方法，然后给出可复算的结论。',
  'full-stack': '帮我设计并实现一个可以离线使用的网页应用，主要功能是',
  slides: '根据下面的材料做一份可演练的演示稿，逐页提供讲者备注。',
}
