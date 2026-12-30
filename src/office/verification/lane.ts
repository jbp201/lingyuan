import type { ChatEntry, Thread } from '../../core/types'
import { scope, threadById, useStoreStatus } from '../../core/app'
import type { Tool, ToolContext } from '../../engine'
import type { OfficeChecks, OfficeReport, OfficeVersion } from '../check/contract'
import type { Work } from '../../studio/model'

export type ExportLink = {
  key: string
  version: OfficeVersion
  report?: OfficeReport
  checkedAt?: number
  via?: 'assistant' | 'local'
}
export type RegisterWork = (work: Work, ctx: ToolContext) => Promise<string | undefined>

export function available(t: Thread, u: ChatEntry) {
  return (
    u.mode === 'execute' &&
    !t.origin &&
    !u.origin &&
    !u.sentBy &&
    !u.contextForeign &&
    !u.windowTask &&
    !u.writing &&
    !u.planStep &&
    !u.consultOnly &&
    !u.attachments?.some((a) => a.analysis || a.work || a.sourceVersion) &&
    (!u.goal || ['document', 'slides', 'sheet'].includes(u.goal.target))
  )
}
export const asksForChecks = (text: string) =>
  /(?:回读|自检|验收|检查|核对|复查|复核|核查|校验|检验|审校|验证|验算|排查|check|verify|audit)/iu.test(
    text,
  )
export function offerCheck(t: Thread, u: ChatEntry) {
  return (
    available(t, u) &&
    !u.onlyReply &&
    (!!u.goal ||
      u.composerMode === 'execute' ||
      /(?:Excel|Word|PPT|xlsx|docx|演示|工作簿|表格|文稿|幻灯|会议纪要|演讲稿|文档|排班表|统计表|论文|公式|脚注|目录域)/iu.test(
        u.text,
      ) ||
      asksForChecks(u.text) ||
      /^(?:office-clerk|slides|academic|defense|statistics)$/.test(u.skill || ''))
  )
}
export const checkSchema = {
  name: 'check_office',
  risk: 'read' as const,
  description:
    '只检查本轮刚创建的 Word、Excel 或 PowerPoint 作品。先完成 create_work，再用其返回的核查编号在本机导出并回读，核对结构、计数、公式和排版提示。每份最多一次，只返回固定诊断和统计。不能验证业务事实或所有设备的渲染。检查有疑点时直接告诉用户具体位置。不能为此重复创建文件。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: {
        type: 'string',
        minLength: 2,
        maxLength: 3,
        description: '本轮 create_work 已返回的 F 开头短编号，不接受作品 ID 或路径。',
      },
    },
  },
}

export function exportChecks(
  owner: string,
  thread: string,
  run: string,
  offered: boolean,
  live: () => boolean,
  record: (link: ExportLink) => void,
) {
  const incarnation = useStoreStatus.getState()
  let checks: OfficeChecks | undefined
  const tickets = new Map<string, OfficeVersion>()
  const used = new Set<string>()
  let closed = false
  function current(ctx: ToolContext) {
    ctx.signal.throwIfAborted()
    if (
      closed ||
      ctx.runId !== run ||
      ctx.mode !== 'execute' ||
      !live() ||
      scope() !== owner ||
      useStoreStatus.getState() !== incarnation ||
      !incarnation.ready
    )
      throw Error('本轮导出检查已结束。')
  }
  function issued(ctx: ToolContext, key: string) {
    current(ctx)
    const version = tickets.get(key)
    const turn = threadById(thread)
    const message = turn?.entries.find((e) => e.id === run)
    if (
      !version ||
      !turn ||
      turn.origin ||
      message?.state !== 'running' ||
      !message.artifacts?.some((a) => a.id === version.id && a.kind === version.kind)
    )
      throw Error('请选择本轮生成作品时返回的核查编号。')
    return version
  }
  const register: RegisterWork = async (work, ctx) => {
    // A failed inspection cannot undo or hide a successful creation.
    try {
      current(ctx)
      if (!checks) {
        const { createOfficeChecks } = await import('../check')
        current(ctx)
        checks = createOfficeChecks(owner)
      }
      const key = checks.register(run, work)
      if (!key) return
      const version = await checks.version(run, key, ctx.signal)
      current(ctx)
      tickets.set(key, version)
      record({ key, version })
      return offered ? key : undefined
    } catch {
      return
    }
  }
  const tool: Tool = {
    ...checkSchema,
    async prepare(args, ctx) {
      const key = String(args.key)
      const v = issued(ctx, key)
      if (used.has(key)) throw Error('本轮已经检查过这份作品，请根据已有结果答复。')
      return {
        summary: '导出检查 · ' + { document: 'Word', sheet: 'Excel', slides: '演示文稿' }[v.kind],
        prepared: key,
      }
    },
    async execute(args, ctx) {
      const key = String(args.key)
      const version = issued(ctx, key)
      if (!checks || ctx.prepared !== key || used.has(key)) throw Error('核查编号不可用。')
      used.add(key)
      const result = await checks.inspect(run, key, ctx.signal)
      issued(ctx, key)
      if (result.report.version.id !== version.id || result.report.version.digest !== version.digest)
        throw Error('作品已经变化，请在本机核对。')
      record({ key, version, report: result.report, checkedAt: Date.now(), via: 'assistant' })
      return { text: result.text, ok: result.report.status !== 'blocked', reference: 'export-check:' + key }
    },
  }
  return {
    register,
    tool,
    close() {
      closed = true
      checks?.clear()
      tickets.clear()
      used.clear()
    },
  }
}
