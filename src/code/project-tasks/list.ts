import type { CodeWorkspace, CodeState } from '../workspace'
import type { Tool, ToolContext } from '../../engine/contracts'
import { catalog, manifestPath, type Catalog, type Task } from './catalog'
import { taskSchema } from './protocol'

export function dirtyInputs(state: CodeState, entries: string[] = []) {
  const names = new Set([manifestPath, ...entries].map((p) => p.toLowerCase()))
  return state.tabs.some(
    (item) => names.has(item.path.toLowerCase()) && (!item.base || item.base.text !== item.text),
  )
}

export async function savedCatalog(workspace: CodeWorkspace, lease: string): Promise<Catalog> {
  if (workspace.assertCurrent(lease).kind !== 'desktop') throw Error('请先打开本机项目文件夹。')
  if (dirtyInputs(workspace.getState())) throw Error('请先保存 package.json 的修改，再查看项目任务。')
  let file
  try {
    file = await workspace.read(manifestPath, lease)
  } catch {
    throw Error('无法读取根目录的 package.json。请核对项目与文件。')
  }
  workspace.assertCurrent(lease)
  if (dirtyInputs(workspace.getState())) throw Error('package.json 有未保存的修改，请先保存再核对。')
  return catalog(file.text, file.version)
}

export function prepareTask(
  workspace: CodeWorkspace,
  lease: string,
  item: Task,
  version: string,
  run?: string,
) {
  if (dirtyInputs(workspace.getState(), item.entries))
    throw Error('请先保存 package.json 或任务入口的修改，再核对执行。')
  return workspace.prepareCommand(
    { program: 'npm', args: ['run', item.name], expectedPackage: version },
    run,
    lease,
  )
}

function page(value: Catalog, offset: number, budget: number, seen: Set<string>) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('请指定有效的任务起点。')
  if (offset > value.tasks.length) throw Error('清单范围已变化，请从头查看。')
  const items: { name: string; kind: string; stages: string[] }[] = []
  const sent = (text: string) => {
    for (const item of items) seen.add(item.name)
    return text
  }
  const render = () =>
    JSON.stringify({
      tasks: items,
      ...(items.length
        ? { usage: 'run_project 仅传 action="npm_run" 和 script=用户要求的任务名，省略 path。' }
        : {}),
      total: value.tasks.length,
      omitted: value.omitted,
      ...(offset + items.length < value.tasks.length ? { nextOffset: offset + items.length } : {}),
    })
  for (const item of value.tasks.slice(offset, offset + 24)) {
    items.push({ name: item.name, kind: item.kind, stages: item.stages.map((s) => s.name) })
    if (render().length > budget) {
      if (items.length === 1) {
        const partial = JSON.stringify({
          tasks: items,
          ...(offset + 1 < value.tasks.length ? { nextOffset: offset + 1 } : {}),
        })
        if (partial.length <= budget) return sent(partial)
      }
      items.pop()
      break
    }
  }
  if (!items.length && offset < value.tasks.length)
    return budget >= 29 ? '{"error":"output_too_small"}' : '{}'
  const text = render()
  return text.length <= budget ? sent(text) : '{}'
}

export function projectTasks(workspace: CodeWorkspace, lease: string, enabled: () => boolean) {
  let observed: { run: string; version: string; seen: Set<string> } | undefined
  const current = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted()
    if (!enabled() || !['execute', 'plan'].includes(ctx.mode)) throw Error('当前项目或对话已变化。')
    workspace.assertCurrent(lease)
  }
  const inspect = async (ctx: ToolContext, reset: boolean) => {
    current(ctx)
    const saved = await savedCatalog(workspace, lease)
    current(ctx)
    if (!reset && observed?.run === ctx.runId && observed.version !== saved.version)
      throw Error('package.json 已更新。请重新调用 project_tasks 核对最新任务。')
    if (observed?.run !== ctx.runId || observed?.version !== saved.version)
      observed = { run: ctx.runId, version: saved.version, seen: new Set() }
    return { saved, seen: observed.seen }
  }
  const listing: Tool = {
    ...taskSchema,
    async execute(args, ctx) {
      const offset = Number(args.offset ?? 0)
      const { saved, seen } = await inspect(ctx, offset === 0)
      return { text: page(saved, offset, Math.min(2500, ctx.outputChars ?? 2500), seen) }
    },
  }
  return {
    listing,
    current,
    async prepare(name: unknown, ctx: ToolContext) {
      if (ctx.mode !== 'execute' || typeof name !== 'string')
        throw Error('请明确选择一个已声明的项目任务。')
      if (observed?.run !== ctx.runId || !observed.seen.has(name))
        throw Error('请先用 project_tasks 核对本次任务名，若有后续页请继续读取。')
      const { saved } = await inspect(ctx, false)
      const task = saved.tasks.find((t) => t.name === name)
      if (!task) throw Error('未列出此单次任务。请用 project_tasks 核对名称和范围，不尝试其他命令代替。')
      try {
        return await prepareTask(workspace, lease, task, saved.version, ctx.runId)
      } catch (err) {
        throw taskError(err)
      }
    },
  }
}

/** Never pass native errors (including absolute paths, environment and source) through to a model. */
export function taskError(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  if (/已改变|已更新|已变化|过期|失效/.test(message))
    return Error('清单、脚本或项目已变化，未执行。请用 project_tasks 重新核对。')
  if (/未保存|请先保存/.test(message)) return Error('清单或任务入口有未保存的修改，未执行。')
  if (/未找到 node|没有 npm|未找到 npm/.test(message))
    return Error('本机未找到可用的 Node.js 和 npm，未运行。不要安装依赖或改用其他程序。')
  return Error('无法核对或启动当前项目任务，请在原电脑查看运行输出。')
}
