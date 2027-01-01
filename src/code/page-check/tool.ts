import type { FileSet } from '../../delivery/files'
import type { Tool, ToolContext } from '../../engine/contracts'
import { pageSchema } from './schema'
import { currentCopy, executeCopy } from './run'
import { describe, outcome, snapshot, type Copy } from './snapshot'

type Proposal = { copy: Copy; ticket: string; total: number; version: string; call: string }

export function pageTool(owner: string, thread: string, latest: () => FileSet | undefined): Tool {
  const api = window.lingyuan?.pageCheck
  const pending = new Set<Proposal>()
  const issued = new Set<string>()
  function available(ctx: ToolContext, copy: Copy) {
    ctx.signal.throwIfAborted()
    if (
      !api ||
      ctx.mode !== 'execute' ||
      copy.run !== ctx.runId ||
      copy.set !== latest() ||
      !currentCopy(copy)
    )
      throw Error('仅可在本机原对话核对本轮刚生成的网页。')
    return api
  }
  return {
    ...pageSchema,
    async prepare(args, ctx) {
      const set = latest()
      if (!set) throw Error('请先在本轮用 create_files 交付一个小网页。不能读取旧文件或打开网站。')
      if (issued.has(set.id)) throw Error('这份副本已申请过复核，请勿重复请求。')
      const copy = { owner, thread, run: ctx.runId, set }
      available(ctx, copy)
      const { job, source, version } = await snapshot(copy, args.steps, ctx.callId, false)
      const bridge = available(ctx, copy)
      const ticket = bridge.stage(job)
      const total = job.trial.steps.length
      const plan = { copy, ticket, total, version, call: ctx.callId }
      pending.add(plan)
      issued.add(set.id)
      return {
        summary: '复核网页交互 · ' + source[0][0] + ' · ' + total + ' 步',
        detail: [
          '将运行下列网页副本与脚本。只在本机隔离检查一次，最多 8 秒。不会访问项目或网站。',
          '请确认来源和步骤。仅向模型返回进度、错误类别和数量，不回传页面文字或日志。',
          '',
          ...job.trial.steps.map((step, i) => i + 1 + '. ' + describe(step)),
          '',
          ...source.map(([path, text]) => '【' + path + '】\n' + text),
        ].join('\n'),
        prepared: plan,
        dispose() {
          pending.delete(plan)
          bridge.stop(ticket)
        },
      }
    },
    async execute(_args, ctx) {
      const plan = ctx.prepared as Proposal
      if (!pending.delete(plan) || plan.call !== ctx.callId) throw Error('该网页复核已失效。')
      const { copy, ticket, total, version } = plan
      const bridge = available(ctx, copy)
      const result = await executeCopy(copy, bridge, ticket, ctx.signal)
      const ok = result.code === 'ok'
      return {
        ok,
        reference: ['page', copy.set.id, version, result.code, result.done, result.errors].join(':'),
        text:
          (ok ? '网页复核 · ' : '网页复核未通过 · ') +
          outcome(result, total) +
          '。' +
          (ok
            ? '仅核对了上述步骤，不代表整页或其他设备均可用。'
            : '可确认 ' + result.done + '/' + total + ' 步。请如实说明，勿重复申请。') +
          '原交付文件未改动。',
      }
    },
  }
}
