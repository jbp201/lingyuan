import type { ChatEntry } from './types'
import { taskHint } from './task-mode'
import type { Tool } from '../engine/contracts'
import { repositoryActions, repositoryReads } from '../code/repository/agent/names'

type Candidate = {
  id: string
  label: string
  names: readonly string[]
}
export type ProjectTools = { tools: Tool[]; pendingTool?: (name: string, round: number) => boolean }

const git =
  /(?:\bgit(?:hub|lab)?\b|gitee|\.git\b|\b(?:diff|merge|checkout|worktree|commit|pull|push|rebase|fetch|clone|branch|stash|PR)\b|(?:新建|切换|拉取|合并|推送|当前|本地|远程|列出|查看|创建|重命名|比较|同步|管理|删掉|删除|新开).{0,5}分支|主分支|分支(?:管理|历史|名|列表|合并|切换|状态)|版本库|仓库|提交|工作树|暂存|推送|拉取|合并冲突|变更记录|未提交|代码历史|(?:查看|检查|对比|列出|哪些|当前|本次).{0,6}(?:改动|变动|差异)|版本差异|回退|上个版本|检出|远端)/iu
const office =
  /\b(?:docx?|pptx?|xlsx?|pdf|word|excel|powerpoint)\b|演示|文稿|表格|文档|幻灯片|工作簿|(?:撰写|新建|生成|写一?|一份|制作|汇总).{0,10}报告|附件|导出|生成.{0,4}(?:材料|总结|文件)/iu
const run =
  /终端|运行|命令|启动|测试|编译|调试|依赖|安装|构建|验证|执行|复现|\b(?:run|build|npm|yarn|pnpm|npx|test|check|compile|lint|cargo|pytest|make)\b/iu
const python = /\b(?:python\d?|jupyter|numpy|pandas|pytest|py)\b|数据分析|统计学|回归分析|画图|绘图|拟合/iu
const web =
  /网页|页面|布局|排版|截图|前端|样式|适配|移动端|响应式|站点|浏览器|交互|界面|控件|\b(?:html?|css|less|vue|svelte|react|web|ui|jsx|tsx)\b/iu

/** A local run gets a fresh index after routing and permission selection.
 * No loader can take tools from other projects, roles, accounts or sessions.
 * The explicit execution mode continues to send its complete declarations. */
export function projectToolsForTurn(input: Tool[], turn: ChatEntry, local: boolean): ProjectTools {
  const original = { tools: input }
  if (
    !local ||
    turn.composerMode !== 'auto' ||
    turn.mode !== 'execute' ||
    turn.origin ||
    turn.sentBy ||
    turn.windowTask ||
    turn.planStep ||
    turn.onlyReply ||
    turn.writing ||
    turn.goal ||
    turn.contextForeign ||
    turn.consultOnly ||
    turn.attachments?.some((f) => f.analysis || f.work || f.sourceVersion) ||
    !input.some((t) => t.name === 'read_file') ||
    input.some((t) => t.name === 'load_tools' || t.name.startsWith('computer_'))
  )
    return original

  const text = turn.text
  const hint = taskHint(text)
  const available = new Map(input.map((tool) => [tool.name, tool]))
  const groups: Candidate[] = []
  const offer = (id: string, label: string, all: readonly string[]) => {
    const names = all.filter((name) => available.has(name))
    if (names.length) groups.push({ id, label, names })
  }
  if (!git.test(text)) offer('git', 'Git 仓库与版本管理', [...repositoryReads, ...repositoryActions])
  if (!office.test(text) && !hint.research && (!hint.format || hint.format === 'files'))
    offer('office', '文稿、表格、演示、PDF', ['create_work', 'check_office'])
  if (!web.test(text)) offer('layout', '网页布局检查', ['check_layout'])
  const executionRequest = text
    .replace(/(?:测试|回归)(?:文件|候选|位置|目录|入口|点|在哪|路径)/gu, '')
    .replace(
      /(?:不(?:要|能|用|必)|无需|禁止|避免|别|请勿)(?:再|自动|直接|调用|使用|通过|任何|系统|终端|程序|脚本|命令|运行|执行|测试|编译|构建|调试|shell|\s){1,12}/giu,
      '',
    )
  if (
    !run.test(executionRequest) &&
    !python.test(text) &&
    !/项目任务|类型检查|脚本|用例|断言|复测|typecheck|vitest|jest|eslint/i.test(executionRequest)
  )
    offer('run', '项目任务、运行、模块用例与本机 Python', ['project_tasks', 'run_project', 'run_python_project'])

  // Avoid spending an extra turn for a tiny declaration or changing a
  // specialised one-tool request. Never drop the last ordinary tool.
  const hidden = new Set(groups.flatMap((g) => g.names))
  if (hidden.size < 2 || hidden.size === input.length) return original
  const enabled = new Map<string, number>()
  const choose = (value: unknown) => {
    if (!Array.isArray(value) || !value.length || value.length > groups.length)
      throw Error('请指定需要的工具组。')
    const picked = value.map((id) => {
      const item = groups.find((g) => g.id === id)
      if (!item) throw Error('本轮未提供这个工具组。')
      return item
    })
    return [...new Set(picked)]
  }
  const loader: Tool = {
    name: 'load_tools',
    risk: 'read',
    description:
      '按需取得更多项目工具的用法。传入需要的组名，下一轮再调用组内工具。加载不执行操作，也不授予权限。' +
      groups.map((g) => g.id + '（' + g.label + '）' + g.names.join(',')).join('。'),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['groups'],
      properties: {
        groups: {
          type: 'array',
          minItems: 1,
          maxItems: groups.length,
          items: { type: 'string', enum: groups.map((g) => g.id) },
        },
      },
    },
    async prepare({ groups }) {
      return {
        summary:
          '准备工具 · ' +
          choose(groups)
            .map((g) => g.label)
            .join('、'),
      }
    },
    async execute({ groups }, ctx) {
      ctx.signal.throwIfAborted()
      const names = choose(groups).flatMap((g) => g.names)
      const fresh = names.filter((name) => !enabled.has(name))
      for (const name of fresh) enabled.set(name, ctx.round + 1)
      return JSON.stringify({
        availableNext: names,
        newlyLoaded: fresh.length,
        note: '没有执行文件、仓库或命令操作。每项授权仍单独核对。',
      })
    },
  }
  const size = ({ name, description, parameters }: Tool) =>
    JSON.stringify({ name, description, parameters }).length
  const savings = [...hidden].reduce((n, name) => n + size(available.get(name)!), 0) - size(loader)
  if (savings < 800) return original
  return {
    tools: [...input, loader],
    pendingTool(name, round) {
      return hidden.has(name) && (enabled.get(name) ?? Infinity) > round
    },
  }
}
