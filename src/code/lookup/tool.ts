import type { Tool, ToolContext } from '../../engine/contracts'
import type { CodeWorkspace } from '../workspace'
import type { ScanMemo } from '../map/types'
import { lookupLabel, lookupSchema, parseLookup } from './schema'

export function lookupTool(workspace: CodeWorkspace, lease: string, active: () => boolean): Tool {
  let known: { run: string; memo: ScanMemo } | undefined
  const check = (context: ToolContext) => {
    context.signal.throwIfAborted()
    if (
      context.mode === 'chat' ||
      !active() ||
      workspace.project?.lease !== lease ||
      workspace.getState().opening
    )
      throw Error('当前对话或项目已变化，无法继续查询。')
    return workspace.assertCurrent(lease).id
  }
  return {
    ...lookupSchema,
    async prepare(raw, ctx) {
      check(ctx)
      return { summary: lookupLabel[parseLookup(raw).action] }
    },
    async execute(raw, ctx) {
      const project = check(ctx)
      const request = parseLookup(raw)
      if (request.action === 'map' && known?.run !== ctx.runId) known = { run: ctx.runId, memo: {} }
      try {
        const { runLookup } = await import('./run')
        const reply = await runLookup(request, {
          workspace,
          lease,
          project,
          signal: ctx.signal,
          outputChars: ctx.outputChars,
          memo: request.action === 'map' ? known?.memo : undefined,
          check: () => check(ctx),
        })
        check(ctx)
        return reply
      } catch (error) {
        check(ctx)
        // Do not echo raw platform errors, local URLs or compiler exceptions.
        const message = error instanceof Error ? error.message : ''
        if (error instanceof DOMException && error.name === 'TimeoutError')
          throw Error('内置检查超时，请改用单文件查询或缩小项目。')
        if (
          /^(?:查询时|当前项目没有|当前文件过大|未能读取该项目|本次结果没有|此位置过长|此处没有相符|光标位置已变化)/.test(
            message,
          ) &&
          message.length < 110
        )
          throw Error(message)
        throw Error('未能在已授权的项目内完成代码查询，请核对路径和保存状态。')
      }
    },
  }
}
