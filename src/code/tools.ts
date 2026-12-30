import type { Tool, ToolArgs, ToolContext, ToolPreview } from '../engine/contracts'
import type { ChangePlan, FileChange, FileSnapshot, WorkspaceCommand, WorkspaceProject } from './contracts'
import { normalized, relativeName } from './files'
import { scriptKind } from './isolated'
import { supported } from './compiler/protocol'
import { reviewText } from './patch'
import type { CodeWorkspace, LocalCommand } from './workspace'

const word = { type: 'string', minLength: 1 }
const line = { type: 'integer', minimum: 1 }
const schema = (properties: ToolArgs, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

function edit(request: ToolArgs, previous: FileSnapshot | undefined): FileChange {
  const path = relativeName(String(request.path))
  const edits = request.edits
  if (Array.isArray(edits) && edits.length) {
    if (!previous || request.text !== undefined)
      throw new Error(path + ' 需要先读取当前版本，且仅提交局部替换。')
    let text = previous.text
    for (const operation of edits) {
      const before = normalized(operation.before)
      if (!before || !text.includes(before))
        throw new Error('没有找到 ' + path + ' 中的原始内容，请重新读取。')
      if (text.indexOf(before) !== text.lastIndexOf(before))
        throw new Error(path + ' 中有重复片段，请提供更多上下文以唯一定位。')
      text = text.replace(before, () => normalized(operation.after))
    }
    return { path, previous: previous.version, text }
  }
  if (typeof request.text !== 'string') throw new Error('新建文件需提供 text，修改文件可提供 edits。')
  return { path, previous: previous?.version ?? null, text: normalized(request.text) }
}

function nativeCommand(args: ToolArgs): WorkspaceCommand {
  switch (args.action) {
    case 'git_status':
      return { program: 'git', args: ['status'] }
    case 'git_log':
      return { program: 'git', args: ['log'] }
    case 'git_diff':
      return { program: 'git', args: args.path ? ['diff', relativeName(String(args.path))] : ['diff'] }
    case 'npm_run':
      return { program: 'npm', args: ['run', String(args.script ?? '')] }
    case 'node_check':
      return { program: 'node', args: ['--check', relativeName(String(args.path ?? ''))] }
    case 'node_file':
      return { program: 'node', args: [relativeName(String(args.path ?? ''))] }
    default:
      throw new Error('不支持此项目命令。')
  }
}

function proposal(workspace: CodeWorkspace, plan: ChangePlan): ToolPreview {
  return {
    summary: plan.title + ' · ' + plan.files.length + ' 个文件',
    detail: reviewText(plan),
    prepared: plan,
    dispose: () => workspace.discard(plan),
  }
}

export function projectTools(workspace: CodeWorkspace, project: WorkspaceProject): Tool[] {
  const lease = project.lease
  const seen = new Map<string, FileSnapshot>()
  function current(ctx: ToolContext) {
    ctx.signal.throwIfAborted()
    workspace.assertCurrent(lease)
  }
  function clean(path: string) {
    if (workspace.isDirty(path)) throw new Error('编辑器中有未保存的修改，请先保存 ' + path + '。')
  }
  const isolated = ['javascript', 'typescript', 'python', 'modules']
  const actions =
    project.kind === 'desktop'
      ? [...isolated, 'git_status', 'git_diff', 'git_log', 'node_check', 'node_file', 'npm_run']
      : isolated
  return [
    {
      name: 'list_files',
      risk: 'read',
      description: '列出当前项目可访问的源码文件，返回项目相对路径。prefix 可限定目录。',
      parameters: schema({ prefix: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }),
      async execute(args, ctx) {
        current(ctx)
        await workspace.refresh()
        current(ctx)
        const { files, truncated } = workspace.getState()
        const prefix = String(args.prefix ?? '').replace(/^\.\//, '')
        const offset = Number(args.offset ?? 0)
        const list = files.filter((file) => file.path.startsWith(prefix))
        return JSON.stringify({
          project: project.name,
          total: list.length,
          truncated,
          files: list.slice(offset, offset + 160).map((file) => file.path),
          next: offset + 160 < list.length ? offset + 160 : undefined,
        })
      },
    },
    {
      name: 'search_files',
      risk: 'read',
      description: '在已保存的项目文本内做字面量搜索，返回相对路径、行、列和片段。path 可限定目录或文件。',
      parameters: schema({ query: word, path: word, matchCase: { type: 'boolean' } }, ['query']),
      async execute(args, ctx) {
        current(ctx)
        const result = await workspace.find(
          {
            query: String(args.query),
            path: args.path ? String(args.path) : undefined,
            matchCase: args.matchCase === true,
            limit: 35,
          },
          lease,
        )
        current(ctx)
        return JSON.stringify(result)
      },
    },
    {
      name: 'read_file',
      risk: 'read',
      description:
        '按行读取已保存的文本文件。行号从 1 开始，endLine 含末行。修改已有文件前必须先用此工具读取。',
      parameters: schema({ path: word, startLine: line, endLine: line }, ['path']),
      async execute(args, ctx) {
        current(ctx)
        const path = relativeName(String(args.path))
        clean(path)
        const file = await workspace.read(path, lease)
        current(ctx)
        const lines = file.text.split('\n')
        const start = Number(args.startLine ?? 1)
        const end = Math.min(lines.length, Number(args.endLine ?? start + 199), start + 399)
        if (start > end) throw new Error('行号超出文件范围，当前共有 ' + lines.length + ' 行。')
        seen.set(ctx.runId + '\0' + path, file)
        return JSON.stringify({
          path,
          startLine: start,
          endLine: end,
          totalLines: lines.length,
          text: lines.slice(start - 1, end).join('\n'),
        })
      },
    },
    {
      name: 'check_syntax',
      risk: 'read',
      description:
        '检查已保存的文件。JavaScript、TypeScript 同时检查内置类型和本地依赖，其他支持 Python、CSS、HTML、JSON 或 Markdown 语法。不会运行源码。',
      parameters: schema({ path: word }, ['path']),
      async execute(args, ctx) {
        current(ctx)
        const path = relativeName(String(args.path))
        clean(path)
        const file = await workspace.read(path, lease)
        if (supported(path) && typeof Worker !== 'undefined') {
          const { CompilerSession } = await import('./compiler/client')
          current(ctx)
          const compiler = new CompilerSession()
          try {
            const sources = await workspace.inspectionSources(file, ctx.signal, 'file', true)
            const findings = await compiler.check(sources, path, 'file', ctx.signal)
            current(ctx)
            return {
              ok: !findings.issues.some((issue) => issue.severity === 'error'),
              text: JSON.stringify({ path, ...findings }),
            }
          } finally {
            compiler.dispose()
          }
        }
        const { syntaxIssues } = await import('./syntax')
        current(ctx)
        const issues = await syntaxIssues(file)
        return { ok: !issues.length, text: JSON.stringify({ path, issues }) }
      },
    },
    {
      name: 'edit_files',
      risk: 'write',
      description:
        '在当前项目中按会话的文件权限一次写入一批修改。新文件用 text，已读取文件可用 text 完整写入或 edits 数组按顺序进行唯一原文替换。省略不变的文件。',
      parameters: schema(
        {
          title: word,
          files: {
            type: 'array',
            minItems: 1,
            maxItems: 30,
            items: schema(
              {
                path: word,
                text: { type: 'string' },
                edits: {
                  type: 'array',
                  maxItems: 50,
                  items: schema({ before: word, after: { type: 'string' } }, ['before', 'after']),
                },
              },
              ['path'],
            ),
          },
        },
        ['title', 'files'],
      ),
      async prepare(args, ctx) {
        current(ctx)
        const files = (args.files as ToolArgs[]).map((item) => {
          const path = relativeName(String(item.path))
          clean(path)
          const prior = seen.get(ctx.runId + '\0' + path)
          if (!prior && workspace.getState().files.some((file) => file.path === path))
            throw new Error('请先用 read_file 读取 ' + path)
          return edit(item, prior)
        })
        const plan = await workspace.prepare(String(args.title).slice(0, 140), files, ctx.runId, lease)
        current(ctx)
        return proposal(workspace, plan)
      },
      async execute(_args, ctx) {
        current(ctx)
        const plan = ctx.prepared as ChangePlan
        if (plan?.lease !== lease || plan.runId !== ctx.runId) throw new Error('提交预览已失效。')
        const result = await workspace.apply(plan)
        for (const file of result.files) seen.set(ctx.runId + '\0' + file.path, file)
        return {
          text: JSON.stringify({ saved: result.checkpoint.paths, checkpoint: result.checkpoint.id }),
          reference: result.checkpoint.id,
        }
      },
    },
    {
      name: 'run_project',
      risk: 'command',
      description:
        '用户批准后运行代码。多文件 JS 或 TS 用 modules 并指定 path 入口，自动准备项目内的本地相对导入与 JSON 依赖，不支持第三方包及 Node 系统接口。javascript、typescript、python 仅执行单文件。内置运行器不联网，Python 已含 NumPy 与 pandas。桌面可选 Git、Node 或指定 npm 脚本。',
      parameters: schema({ action: { type: 'string', enum: actions }, path: word, script: word }, [
        'action',
      ]),
      async prepare(args, ctx) {
        current(ctx)
        let prepared: LocalCommand
        if (isolated.includes(String(args.action))) {
          const path = relativeName(String(args.path ?? ''))
          if (args.action !== 'modules' && scriptKind(path) !== args.action)
            throw new Error('请选择与运行语言一致的独立脚本文件。')
          clean(path)
          const file = await workspace.read(path, lease)
          if (file.text.length > 160000) throw new Error('请先将运行脚本缩小到可完整审阅的范围。')
          prepared =
            args.action === 'modules'
              ? await workspace.prepareModules(file, ctx.signal, ctx.runId, lease)
              : workspace.prepareScript(file, ctx.runId, lease)
        } else prepared = await workspace.prepareCommand(nativeCommand(args), ctx.runId, lease)
        current(ctx)
        const command = prepared.type === 'native' ? prepared.plan : undefined
        return {
          summary:
            prepared.type === 'native'
              ? [prepared.plan.command.program, ...prepared.plan.command.args].join(' ')
              : '在沙盒运行 ' +
                prepared.source.path +
                (prepared.bundle ? ' 及本地依赖 · 共 ' + prepared.bundle.units.length + ' 个文件' : ''),
          detail: prepared.type === 'native' ? prepared.plan.preview : prepared.preview,
          prepared,
          dispose: command ? () => workspace.discard(command) : undefined,
        }
      },
      async execute(_args, ctx) {
        current(ctx)
        const action = ctx.prepared as LocalCommand
        if (!action || (action.type === 'native' ? action.plan.runId : action.runId) !== ctx.runId)
          throw new Error('命令审阅已失效。')
        const result = await workspace.run(action, ctx.signal)
        return {
          ok: result.status === 'finished',
          text: JSON.stringify(result),
          reference: result.requestId,
        }
      },
    },
  ]
}
