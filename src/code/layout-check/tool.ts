import type { Tool, ToolContext } from '../../engine/contracts'
import type { CodeWorkspace } from '../workspace'
import { request, schema } from './contract'

export function layoutTool(workspace: CodeWorkspace, lease: string, active: () => boolean): Tool {
  const current = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    if (ctx.mode === 'chat' || !active() || workspace.project?.lease !== lease)
      throw Error('当前项目已切换，请重新选择。')
    return workspace.assertCurrent(lease).id
  }
  return {
    ...schema,
    async prepare(args, ctx) {
      current(ctx)
      request(args)
      return { summary: '检查手机和桌面静态布局' }
    },
    async execute(args, ctx) {
      const project = current(ctx)
      const { path, offset } = request(args)
      const [{ checkPage }, { feedback }] = await Promise.all([import('./check'), import('./result')])
      const result = await checkPage({ workspace, lease, active, signal: ctx.signal }, path)
      current(ctx)
      return feedback(project, result, offset)
    },
  }
}
