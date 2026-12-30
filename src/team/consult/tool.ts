import type { Tool, ToolContext } from '../../engine'
import { consultSchema, type ConsultLink } from './contract'
import type { LocalProposal } from './ticket'

export function teamTool(
  owner: string,
  thread: string,
  binding: string,
  active: () => boolean,
  link: (value: ConsultLink) => void,
): Tool {
  let offered = false
  const check = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    if (ctx.mode !== 'execute' || !active()) throw Error('原任务已结束。')
  }
  return {
    ...consultSchema,
    async prepare(args, ctx) {
      check(ctx)
      if (offered) throw Error('本轮已提出过分工，不会再次申请。请结合现有结果完成。')
      const { prepare } = await import('./ticket')
      check(ctx)
      const ticket = await prepare(owner, thread, binding, args, ctx, active, link)
      offered = true
      return {
        summary: '团队分工 · 等待本机核对',
        prepared: ticket,
        dispose: () => ticket.dispose(),
      }
    },
    async execute(_args, ctx) {
      check(ctx)
      const item = ctx.prepared as LocalProposal | undefined
      if (!item || item.run !== ctx.runId || item.call !== ctx.callId) throw Error('本次分工已经失效。')
      return item.runTeam(ctx)
    },
  }
}
