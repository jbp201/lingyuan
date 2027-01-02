import {
  Box,
  CalendarDays,
  ClipboardList,
  FilePenLine,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Folder,
  Globe2,
  KeyRound,
  Plug,
  MessageSquare,
  Network,
  NotebookPen,
  Presentation,
  Sparkles,
  SquarePen,
  Wrench,
  Brain,
  Cpu,
} from 'lucide-react'
import { pendingQuestion } from '../core/questions'
import { findDelivery, latestDelivery } from '../outputshelf/search-name'
import { entryText } from '../core/history'
import {
  data,
  go,
  id,
  newChat,
  openPlan,
  openStudio,
  openThread,
  resumeDraft,
  show,
  short,
  when,
} from '../core/app'
import { allSkills, skillCommand } from '../core/skills'
import { shortcuts } from './layout'
import { kindLabels } from '../core/tools'
import { platform } from '../platform'
import { pinChat, pinForm } from './pins'
import { useDraftList } from '../core/drafts'
import type { Thread, SearchTarget } from '../core/types'
import type { StudioKind } from '../studio/contract'
import { planner } from '../planner/store'
import { dateLabel } from '../planner/dates'
import { invokeSkill } from './Composer'
import { pages } from './navigation'
import type { Glyph } from './primitives'
import { detailHits, fields, type MessageField } from './search-fields'

export const groups = [
  '全部',
  '对话',
  '作品',
  '草稿',
  '项目',
  '笔记',
  '日程',
  '模板',
  '技能',
  '工具',
] as const
export type Group = (typeof groups)[number]
export function searchGroup(query: string, group: Group): Group {
  const q = query.trimStart()
  if (q.startsWith('>') || /^\/(?:api|mcp)\s*$/i.test(q)) return '工具'
  return q.startsWith('/') ? '技能' : group
}
export type Result = {
  key: string
  location?: { thread: string; entry: string; target?: SearchTarget }
  homeKey?: string
  group: Exclude<Group, '全部'>
  title: string
  note: string
  icon: Glyph
  words?: string
  body?: string
  at?: number
  open: () => void
}
const hints: Record<string, string> = {
  home: '开始 聊天 新建',
  planner: '日历 calendar ics 计划 提醒',
  tasks: '对话进度 历史 审核 手机任务',
  studio:
    'office word 论文 毕业答辩 文稿 报告 电子表格 excel ppt 幻灯片 pdf 文献 引文 学术海报 月报 透视 返修 并排写作',
  team: '角色辩论 讨论 交叉评审 多模型 对比 compare',
  library: '资料库 收藏',
  code: 'code 编辑器 git 运行 项目 预览 javascript typescript',
  knowledge: '查资料 引用 证据 检索',
  skills: 'skills 角色 指令 专家 市场 扩展',
  usage: '开销 账单 预算 token 费用 明细 日志',
  organize: '分类 去重 重命名 压缩 文件清单 报销',
  link: '连接 安卓 手机 电脑 配对 扫码 内网 远程 接力 收件箱 发送文件',
  models: 'deepseek 模型配置 供应商 分组 切换 令牌 token 模型管理 已保存的模型 默认模型',
  python: 'csv 数据分析 numpy pandas 统计 代码 画图',
  creative: '3d glb obj 建模 渲染 设计 游戏',
  board: '白板 思维导图 流程图 甘特图 画布',
  scan: '扫描 ocr 识字 pdf 选页 手写 照片 遮挡 可检索 pdf',
  listen: '本机音频 语音识别 录音转写 会议纪要 访谈 课堂 字幕 srt vtt wav mp3',
  study: '学习卡片 闪卡 复习 记忆 间隔复习 抽认卡 错题 题库 知识卡 练习 自测',
  tools: '工具箱 二维码 智能打开',
  transfer: '打包 导入 恢复 zip',
  vault: '加密备份 换机 密码 恢复',
  chatImport: '导入旧对话 历史对话 对话迁移 ChatGPT DeepSeek conversations.json ZIP',
  settings: '账号 登录 主题 设置 通知',
}
const kinds: Record<StudioKind, Glyph> = {
  document: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  pdf: FileText,
  research: Globe2,
}
export function baseIndex(): Result[] {
  const d = data()
  const collect: Result[] = [
    ...(platform.kind === 'browser'
      ? []
      : [
          {
            key: 'tool-mcp',
            title: '工具服务',
            note: '添加或选择 MCP 工具',
            group: '工具' as const,
            icon: Plug,
            words: 'MCP 外部工具 接入工具 服务连接',
            open: () => show({ activeDialog: 'mcp' }),
          },
        ]),
    {
      key: 'new',
      title: '开始新对话',
      group: '工具',
      note: 'Ctrl + N',
      icon: SquarePen,
      open: () => newChat(),
    },
    {
      key: 'connect-api',
      title: '第三方 API',
      group: '工具',
      note: '添加 DeepSeek 或自定义接口',
      icon: KeyRound,
      words:
        '添加 API 密钥 API Key apikey 接口地址 base url 自定义 API 自定义模型 第三方模型 三方接口 第三方接口 DeepSeek API 直连 中转站 服务商 模型配置 openai anthropic',
      open: () => show({ activeDialog: 'api' }),
    },
    {
      key: 'todo',
      title: '新建日程',
      group: '工具',
      note: '待办与提醒',
      icon: CalendarDays,
      open: () => openPlan({ title: '' }),
    },
  ]
  for (const kind of ['document', 'sheet', 'slides', 'research'] as StudioKind[]) {
    collect.push({
      key: 'new/' + kind,
      group: '工具',
      title: '新建' + (kind === 'document' || kind === 'sheet' ? ' ' : '') + kindLabels[kind],
      note: '科研办公',
      words:
        kind === 'document'
          ? '写论文 docx 文档'
          : kind === 'sheet'
            ? '数据 xlsx'
            : kind === 'slides'
              ? 'ppt powerpoint 幻灯片'
              : '参考文献 题录 bibtex',
      icon: kind === 'document' ? FilePlus2 : kinds[kind],
      open: () => openStudio({ kind }),
    })
  }
  for (const [key, [name, Icon]] of Object.entries(pages)) {
    if (key === 'thread') continue
    collect.push({
      group: '工具',
      key: 'tool/' + key,
      title: name,
      note: '打开工具',
      words: key + ' ' + (hints[key] || ''),
      icon: Icon,
      open: () => go(key as keyof typeof pages),
    })
  }
  for (const tool of shortcuts.filter((t) => ['math', 'qr', 'text', 'ocr', 'compare'].includes(t.key))) {
    collect.push({
      key: 'utility/' + tool.key,
      title: tool.title,
      note: tool.desc,
      group: '工具',
      icon: tool.icon,
      words: '工具箱 ' + tool.key + ' ' + tool.desc,
      open: tool.open,
    })
  }
  for (const project of d.projects)
    collect.push({
      key: 'project/' + project.id,
      group: '项目',
      title: project.title,
      icon: Folder,
      body: project.goal,
      at: project.updated,
      note: project.due ? '截止 ' + project.due : when(project.updated),
      open: () => go('spaces', { project: project.id }),
    })
  for (const n of d.notes)
    collect.push({
      key: 'note/' + n.id,
      group: '笔记',
      title: n.title,
      icon: NotebookPen,
      body: n.content,
      words: n.tags.join(' '),
      at: n.updated,
      note: n.tags.join(' · ') || when(n.updated),
      open: () => go('library', { noteId: n.id, project: n.project }),
    })
  for (const v of useDraftList.getState().items)
    collect.push({
      key: 'draft/' + v.key,
      group: '草稿',
      title: short(v.value.draft || v.value.attachments[0]?.name || '草稿', 55),
      icon: FilePenLine,
      at: v.when,
      body: v.value.draft,
      words: v.value.attachments.map((f) => f.name).join(' '),
      note: '未发送 · ' + when(v.when),
      open: () => resumeDraft(v.key),
    })
  for (const s of allSkills())
    collect.push({
      key: 'role/' + s.id,
      group: '技能',
      title: s.name,
      note: s.group + ' · /' + skillCommand(s),
      words: [s.group, skillCommand(s), s.description, ...s.examples].join(' '),
      icon: Sparkles,
      open: () => invokeSkill(s),
    })
  for (const f of d.flows)
    collect.push({
      key: 'flow/' + f.id,
      group: '工具',
      title: f.title,
      note: '自定义工作流',
      words: f.description,
      icon: ClipboardList,
      open: () => go('workflow'),
    })
  for (const form of d.taskForms) {
    collect.push({
      key: pinForm(form.id),
      group: '模板',
      title: form.title,
      icon: ClipboardList,
      note: '个人任务模板 · ' + form.roleName,
      words: form.fields.map((f) => f.name).join(' '),
      at: form.updated,
      open: () => go('skills', { focusForm: form.id }),
    })
  }
  return collect
}
export async function moreIndex(scope: string): Promise<Result[]> {
  const more: Result[] = []
  await Promise.allSettled([
    import('../listen/references').then(async (m) => {
      more.push(...(await m.indexItems(scope)))
    }),
    import('../study/library').then(async (m) => {
      more.push(...(await m.studyIndex(scope)))
    }),
    import('../guides/forms/presets').then(({ templates }) => {
      for (const form of templates)
        more.push({
          key: 'preset/' + form.id,
          group: '模板',
          title: form.title,
          icon: ClipboardList,
          note: '内置任务模板 · ' + form.roleName,
          words: form.fields.map((f) => f.name).join(' '),
          open: () => go('skills', { focusForm: form.id }),
        })
    }),
    import('../studio/library').then(async ({ listStudioItems }) => {
      for (const item of await listStudioItems(scope))
        more.push({
          key: 'work/' + item.id,
          group: '作品',
          title: item.title,
          note: kindLabels[item.kind] + ' · ' + when(item.updatedAt),
          icon: kinds[item.kind],
          body: item.preview,
          words: kindLabels[item.kind],
          at: item.updatedAt,
          open: () => openStudio({ kind: item.kind, itemId: item.id }),
        })
    }),
    import('../creative/library').then(async ({ listScenes }) => {
      for (const { id: projectId, title, count, updated } of await listScenes(scope))
        more.push({
          key: 'scene/' + projectId,
          group: '作品',
          title,
          note: '3D 场景 · ' + count + ' 个部件',
          words: '模型 3d 游戏',
          at: updated,
          icon: Box,
          open: () => go('creative', { creativeRequest: { id: id(), projectId } }),
        })
    }),
    import('../board/library').then(async ({ listBoards }) => {
      for (const item of await listBoards(scope))
        more.push({
          key: 'board/' + item.id,
          group: '作品',
          title: item.title,
          note: '图解 · ' + item.nodes + ' 个节点',
          words: '白板 图解 流程图',
          icon: Network,
          at: item.updated,
          open: () => go('board', { boardRequest: { id: id(), itemId: item.id } }),
        })
    }),
    (async () => {
      const store = planner(scope)
      await store.load()
      for (const item of store.read().items)
        more.push({
          key: 'task/' + item.id,
          group: '日程',
          title: item.title,
          note: dateLabel(item, true),
          words: [item.location, ...item.checklist.map((s) => s.title)].filter(Boolean).join(' '),
          body: item.details,
          icon: CalendarDays,
          at: item.updated,
          open: () => openPlan({ taskId: item.id }),
        })
    })(),
  ])
  return more
}

const compare = (text: string) => text.toLowerCase()
function match(name: string, words: string[], keywords?: string, body?: string) {
  if (!words.length) return 1
  const basic = compare(name)
  if (basic === words.join(' ')) return 100
  let score = 0
  let more: string | undefined, full: string | undefined
  for (const word of words) {
    const at = basic.indexOf(word)
    if (at >= 0) {
      score += at === 0 ? 32 : 22
      continue
    }
    if (keywords && (more ??= compare(keywords)).includes(word)) {
      score += 10
      continue
    }
    if (body && (full ??= compare(body)).includes(word)) {
      score += 4
      continue
    }
    return 0
  }
  return score
}
const sample = (body: string, words: string[]) => {
  const at = words.length ? Math.max(0, compare(body).indexOf(words[0])) : 0
  const start = Math.max(0, at - 24)
  return (start ? '…' : '') + short(body.slice(start, start + 128), 88)
}
export function find(
  query: string,
  filter: Group,
  within: string | undefined,
  base: Result[],
  threads: Thread[],
  field: MessageField = 'all',
) {
  const q = query.trim()
  const group = within ? '对话' : searchGroup(q, filter)
  const area = group === '对话' ? field : 'all'
  const detailsOnly = area !== 'all' && area !== 'text'
  const text = compare((within ? q : q.replace(/^[/>]/, '')).trim())
  const words = text ? text.split(/\s+/).slice(0, 12) : []
  const found: { item: Result; score: number }[] = []
  for (const item of base) {
    if (detailsOnly) break
    if (group !== '全部' && item.group !== group) continue
    const api =
      item.key === 'connect-api' &&
      /^(?:(?:添加|配置|第三方|自定义|deepseek)?\s*api(?:\s*key)?|密钥|deepseek|自定义接口|中转站|第三方模型|三方api)$/iu.test(
        text,
      )
    const score =
      api || (item.key === 'tool-mcp' && text === 'mcp')
        ? 105
        : match(item.title, words, item.words, item.body)
    if (score)
      found.push({
        item:
          words.length && item.body && !compare(item.title).includes(words[0])
            ? { ...item, note: sample(item.body, words) }
            : item,
        score,
      })
  }
  if (group === '全部' || group === '对话') {
    for (const t of threads) {
      if ((within && t.id !== within) || (!within && !words.length && t.archived)) continue
      const titleMatch = within || detailsOnly ? 0 : match(t.title, words, t.origin?.name)
      const open = (entry?: string) => {
        show({ search: false, searchWithin: undefined })
        openThread(t.id, entry)
      }
      // A literal file name should go to the actual delivery, even if it also
      // appears in the conversation title or a later message.
      const exactFile =
        group === '全部' && /\.[a-z0-9]{1,16}$/iu.test(text) ? latestDelivery(t, [text]) : undefined
      if (titleMatch && !exactFile)
        found.push({
          score: titleMatch,
          item: {
            group: '对话',
            key: t.id,
            homeKey: pinChat(t.id),
            title: t.title,
            note: (t.origin ? t.origin.name + ' · ' : '') + when(t.updated),
            at: t.updated,
            icon: MessageSquare,
            open: () => open(),
          },
        })
      if ((!words.length && !within && !detailsOnly) || (titleMatch && group === '全部' && !exactFile))
        continue
      let count = 0
      const allowance = within ? 100 : group === '全部' ? 1 : detailsOnly ? 24 : 6
      for (let j = exactFile?.index ?? t.entries.length - 1; j >= 0; j--) {
        const m = t.entries[j]
        const files = [
          ...(m.attachments || []).map((a) => a.name),
          ...(m.artifacts || []).map((a) => a.title),
        ].join(' ')
        const body =
          m.questions?.length || m.plan
            ? [pendingQuestion(m)?.title, entryText(m)].filter(Boolean).join('\n')
            : m.text
        const output = detailsOnly ? undefined : (exactFile?.name ?? findDelivery(t, m, words))
        const score = detailsOnly
          ? 0
          : output
            ? output.normalize('NFKC').toLocaleLowerCase() === text.normalize('NFKC')
              ? 100
              : 10 * words.length
            : match('', words, files, body)
        if (!score || (!body && !files && !output)) {
          const details = detailHits(t, m, area, words)
          for (const row of details) {
            const name = fields[row.kind]
            const note = sample(row.text, words)
            const key = row.target?.type === 'step' ? String(row.target.index) : row.kind
            found.push({
              score: words.length ? words.length * 5 : 1,
              item: {
                group: '对话',
                key: t.id + '/' + m.id + '/' + key,
                location: { thread: t.id, entry: m.id, target: row.target },
                homeKey: pinChat(t.id, m.id),
                at: m.at,
                title: within ? note : t.title,
                icon: row.kind === 'action' ? Wrench : row.kind === 'model' ? Cpu : Brain,
                note: within ? name + ' · ' + when(m.at) : note,
                open: () => openThread(t.id, m.id, row.target),
              },
            })
            count++
            if (count >= allowance || !detailsOnly) break
          }
          if (count >= allowance) break
          continue
        }
        const snippet = output ? '交付文件 · ' + output : sample(body, words)
        found.push({
          score,
          item: {
            group: '对话',
            key: t.id + '/' + m.id,
            location: { thread: t.id, entry: m.id },
            homeKey: pinChat(t.id, m.id),
            at: m.at,
            icon: MessageSquare,
            title: within ? snippet || files : t.title,
            note: (m.role === 'user' ? '我' : '灵元') + ' · ' + (within ? when(m.at) : snippet || files),
            open: () => open(m.id),
          },
        })
        if (++count >= allowance) break
      }
    }
  }
  found.sort((a, b) => b.score - a.score || (b.item.at || 0) - (a.item.at || 0))
  if (group === '全部' && !words.length) {
    const samples = found.filter((v) => v.item.group !== '工具' && v.item.group !== '技能').slice(0, 6)
    return [...samples, ...found.filter((v) => v.item.group === '工具').slice(0, 6)].map((v) => v.item)
  }
  return found.slice(0, 100).map((v) => v.item)
}
