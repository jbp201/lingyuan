import { scope } from '../../core/app'
import type { Attachment } from '../../core/types'
import type { Tool, ToolContext } from '../../engine'
import { maxBytes } from '../data'
import { analysisFiles, maxFields, maxName, maxTables } from './context'
import type { Plan } from './plan'

const names = ['summary', 'paired', 'welch', 'regression', 'clean']
const field = (description: string) => ({ type: 'string', description, maxLength: maxName })
let running = false

/** No table access tool is available in chat/plan, and nothing accepts code, a path, or a URL. */
export function analysisTools(owner: string, files: readonly Attachment[]): Tool[] {
  const inputs = analysisFiles(files)
  if (!inputs.length) return []
  if (inputs.length > maxTables || inputs.reduce((sum, item) => sum + item.size, 0) > maxBytes)
    throw new Error('本机分析单次最多 3 张表、合计 8 MiB。请分开提交。')
  if (scope() !== owner || inputs.some((item) => item.analysis.scope !== owner))
    throw new Error('请重新选择当前账号的本机分析表。')
  const tables = inputs.map(({ analysis }) => ({ ...analysis, columns: [...analysis.columns] }))
  const keys = tables.map((_, i) => 'T' + (i + 1))
  const tickets = new Map<object, Plan>()
  const check = (context: ToolContext) => {
    context.signal.throwIfAborted()
    if (context.mode !== 'execute' || scope() !== owner || tables.some((t) => t.scope !== owner))
      throw new Error('当前账号或执行模式已更改，请重新选择本机数据。')
  }
  return [
    {
      name: 'analyze_table',
      risk: 'write',
      description:
        '使用已选表格在本机执行一次固定 Python 分析并保存可复跑的项目，必须等待用户审批。仅使用本轮表号和精确列名，不接受文件路径或自编脚本。各分析相互独立。未返回统计数字时，只引导用户打开本机结果。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['table', 'method'],
        properties: {
          table: { type: 'string', enum: keys, description: '本轮选择的表号，如 T1。' },
          method: {
            type: 'string',
            enum: names,
            description:
              'summary 描述统计；clean 清洗副本；paired 配对前后测；welch 两独立组；regression 一元线性回归。',
          },
          x: field('paired 的前测列，或 regression 的解释变量。'),
          y: field('配对后测、回归结果或 Welch 数值列。summary 可用此列画直方图。'),
          group: field('welch 的分组列。'),
          first: {
            type: 'string',
            maxLength: 100,
            description:
              'Welch 组 A 名称。与 second 一起提供或一起省略，省略要求正好两组，按本机首次出现排序。',
          },
          second: { type: 'string', maxLength: 100, description: 'Welch 组 B 名称。方向为 A 减 B。' },
          id: field('可选的对象编号列，供推断分析核对空白和重复编号。'),
          confidence: { type: 'integer', enum: [90, 95, 99], description: '推断的置信水平，默认 95。' },
          trim: { type: 'boolean', description: 'clean 去除首尾空白，默认开启。' },
          dropBlank: { type: 'boolean', description: 'clean 排除整行空白，默认开启。' },
          dropDuplicates: {
            type: 'boolean',
            description: 'clean 按全部已选列去重，默认关闭。仅用户明确要求时开启。',
          },
          markers: {
            type: 'string',
            maxLength: 180,
            description: 'clean 精确转为空白的标记，以逗号分隔，默认不转换。',
          },
        },
      },
      async prepare(args, ctx) {
        check(ctx)
        const index = keys.indexOf(String(args.table))
        const input = tables[index]
        if (!input || input.columns.length > maxFields) throw new Error('请使用本轮已选数据表。')
        const { prepare } = await import('./plan')
        check(ctx)
        const plan = prepare(args, input, keys[index], ctx)
        const ticket = {}
        tickets.set(ticket, { ...plan, localName: inputs[index].name })
        return {
          summary: plan.title,
          detail: plan.detail,
          prepared: ticket,
          dispose() {
            tickets.delete(ticket)
          },
        }
      },
      async execute(args, ctx) {
        check(ctx)
        const ticket = ctx.prepared
        const plan = ticket && typeof ticket === 'object' ? tickets.get(ticket) : undefined
        if (!plan || !ticket || typeof ticket !== 'object') throw new Error('请重新审批本次分析。')
        tickets.delete(ticket)
        if (
          plan.call !== ctx.callId ||
          plan.run !== ctx.runId ||
          plan.round !== ctx.round ||
          plan.args !== JSON.stringify(args)
        )
          throw new Error('审批后的分析方案有变，请重新确认。')
        if (running) throw new Error('另一项本机分析尚未结束，请稍后再试。')
        running = true
        try {
          const { perform } = await import('./execute')
          check(ctx)
          return await perform(owner, plan, ctx.signal)
        } finally {
          running = false
        }
      },
    },
  ]
}
