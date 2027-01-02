import { fileReadKey } from '../shared/read-queue'
import type { Tool, ToolArgs, ToolContext, ToolPreview } from '../engine/contracts'
import type { ChangePlan, FileChange, WorkspaceCommand, WorkspaceProject } from './contracts'
import { normalized, relativeName } from './files'
import { afterWrite, completeRead, readPage, replaceAt, type Observation } from './text-page'
import { scriptKind } from './isolated'
import { supported } from './compiler/protocol'
import { reviewText } from './patch'
import { hunkEdits, patchLimit } from './source-hunks'
import { ObservedEdits } from './observed-edits'
import { projectSearchTools } from './find/tools'
import { readReference } from './read-records/reference'
import type { CodeWorkspace, LocalCommand } from './workspace'
import { Visibility } from './after-edit/visibility'
import { receipt, skipped } from './after-edit/receipt'
import { inspectWritten } from './after-edit/check'
import { projectTasks, taskError } from './project-tasks/list'
import { taskReceipt } from './project-tasks/receipt'
import { capture } from './project-tasks/versions'
import { rootTaskPath } from './project-tasks/protocol'

const word = { type: 'string', minLength: 1 }
const line = { type: 'integer', minimum: 1 }
const schema = (properties: ToolArgs, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

function edit(
  request: ToolArgs,
  prior: Observation | undefined,
  visible: Visibility,
  observed?: ObservedEdits,
): FileChange {
  const path = relativeName(String(request.path))
  const previous = prior?.file
  const edits = request.patch === undefined ? request.edits : hunkEdits(path, request.patch, prior)
  if (Array.isArray(edits) && edits.length) {
    if (!previous || request.text !== undefined)
      throw new Error(path + ' 需要先读取当前版本，且仅提交局部替换。')
    let text = previous.text
    const mapped = (from: number, removed: number, inserted: number) => {
      observed?.replace(from, removed, inserted)
      visible.replace(from, removed, inserted)
    }
    try {
      for (const operation of edits) text = replaceAt(text, operation, path, mapped)
    } catch (error) {
      // A partial read must not distinguish guessed, unseen text from a
      // literal that does not occur. Full reads retain the detailed errors.
      if (observed && request.patch === undefined)
        throw Error(
          '无法在已读范围内唯一核对原文。请用 read_file 补读，再按前一项修改后的 line、column 定位。',
        )
      throw error
    }
    return { path, previous: previous.version, text }
  }
  if (typeof request.text !== 'string')
    throw new Error('新建文件需提供 text，修改已有文件可用 edits 或 patch。')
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

export function projectTools(
  workspace: CodeWorkspace,
  project: WorkspaceProject,
  taskAccess?: () => boolean,
): Tool[] {
  const lease = project.lease
  const seen = new Map<string, Observation>()
  const changes = new WeakMap<
    ChangePlan,
    { visible: Map<string, Visibility>; observed: Map<string, ObservedEdits> }
  >()
  function current(ctx: ToolContext) {
    ctx.signal.throwIfAborted()
    workspace.assertCurrent(lease)
  }
  function clean(path: string) {
    if (workspace.isDirty(path)) throw new Error('编辑器中有未保存的修改，请先保存 ' + path + '。')
  }
  const isolated = ['javascript', 'typescript', 'python', 'modules']
  const tasks =
    project.kind === 'desktop' && taskAccess ? projectTasks(workspace, lease, taskAccess) : undefined
  const actions =
    project.kind === 'desktop'
      ? [
          ...isolated,
          'git_status',
          'git_diff',
          'git_log',
          'node_check',
          'node_file',
          ...(tasks ? ['npm_run'] : []),
        ]
      : isolated
  return [
    ...projectSearchTools(workspace, project, current),
    ...(tasks ? [tasks.listing] : []),
    {
      name: 'read_file',
      risk: 'read',
      readKey: (args) => fileReadKey(relativeName(String(args.path))),
      description:
        '按行读取保存版，修改前必须先读。需独立查看多个文件时，可在同一回复并列调用，最多四份同时读。行号和 UTF-16 列号从 1 开始，endLine 含末行。长文件或长行按可用空间分页，有 next 时用其中的 startLine 和 startColumn 续读。',
      parameters: schema({ path: word, startLine: line, startColumn: line, endLine: line }, ['path']),
      async execute(args, ctx) {
        current(ctx)
        const path = relativeName(String(args.path))
        clean(path)
        const file = await workspace.read(path, lease)
        current(ctx)
        const key = ctx.runId + '\0' + path
        const page = readPage(file, args, ctx.outputChars ?? 16000, seen.get(key))
        seen.set(key, page.seen)
        return { text: page.payload, reference: readReference(project.id, file, args, page.payload) }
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
        '按授权写入项目。新文件及完整读过的文件可用 text 整体写入。局部修改用 edits 依次按 before 原文精确替换为 after。原文重复时附 line，必要时加 column（从 1 开始，按前一个修改后的行和 UTF-16 列）。也可单独用 patch 提交同路径单文件 unified diff，含 ---/+++、@@ 块头和已读完整原行，不移位。saved 表示已写入。syntax 只作语法提示，发现问题先 read_file 再修复，不重复写入。',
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
                patch: { type: 'string', minLength: 1, maxLength: patchLimit },
                edits: {
                  type: 'array',
                  maxItems: 50,
                  items: schema({ before: word, after: { type: 'string' }, line, column: line }, [
                    'before',
                    'after',
                  ]),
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
        const visible = new Map<string, Visibility>()
        const observed = new Map<string, ObservedEdits>()
        const files = (args.files as ToolArgs[]).map((item) => {
          const path = relativeName(String(item.path))
          clean(path)
          if (item.patch !== undefined && (item.edits !== undefined || item.text !== undefined))
            throw Error('同一文件的 patch 不能与 edits 或 text 混用，请只选一种。')
          const prior = seen.get(ctx.runId + '\0' + path)
          if (!prior && workspace.getState().files.some((file) => file.path === path))
            throw new Error('请先用 read_file 读取 ' + path)
          if (prior && item.text !== undefined && !completeRead(prior))
            throw Error(path + ' 只读取了部分内容。请用 edits 或 patch 局部修改，或续读完整后再整体写入。')
          const allowed = new Visibility(prior)
          visible.set(path, allowed)
          const range = prior && !completeRead(prior) ? new ObservedEdits(prior) : undefined
          if (range) observed.set(path, range)
          return edit(item, prior, allowed, range)
        })
        const plan = await workspace.prepare(String(args.title).slice(0, 140), files, ctx.runId, lease)
        try {
          current(ctx)
          const preview = proposal(workspace, plan)
          changes.set(plan, { visible, observed })
          return preview
        } catch (error) {
          await workspace.discard(plan).catch(() => undefined)
          throw error
        }
      },
      async execute(_args, ctx) {
        current(ctx)
        const plan = ctx.prepared as ChangePlan
        if (plan?.lease !== lease || plan.runId !== ctx.runId) throw new Error('提交预览已失效。')
        const record = changes.get(plan)
        if (!record) throw new Error('提交预览已失效。')
        const { visible, observed } = record
        changes.delete(plan)
        const result = await workspace.apply(plan)
        for (const file of result.files) {
          const key = ctx.runId + '\0' + file.path
          const range = observed.get(file.path)
          seen.set(
            key,
            range ? range.confirmed(file, plan, result.checkpoint) : afterWrite(file, seen.get(key)),
          )
        }
        const { checkpoint } = result
        const saved = receipt(checkpoint, skipped(checkpoint.paths.length, 'stopped'), ctx.outputChars)
        // The write already succeeded. Neither a parser failure nor expiry
        // of this turn can authorize another write or change its outcome.
        if (
          !checkpoint.pending &&
          checkpoint.runId === ctx.runId &&
          checkpoint.paths.length === result.files.length &&
          result.files.every((file) => checkpoint.paths.includes(file.path) && visible.has(file.path))
        )
          ctx.written?.(saved)
        try {
          const checked = await inspectWritten(workspace, project, result.files, visible, ctx.signal)
          return receipt(checkpoint, checked, ctx.outputChars)
        } catch {
          return saved
        }
      },
    },
    {
      name: 'run_project',
      risk: 'command',
      description:
        '用户批准后运行代码。多文件 JS 或 TS 用 modules 并指定 path 入口，自动准备项目内的本地相对导入与 JSON 依赖，不支持第三方包及 Node 系统接口。javascript、typescript、python 仅执行单文件。内置运行器不联网，Python 已含 NumPy 与 pandas。桌面可选 Git、Node。' +
        (tasks
          ? '测试或构建先用 project_tasks。运行清单任务只传 action="npm_run" 和 script=已列任务名，省略 path。项目根目录固定。只回传退出状态及简要诊断。'
          : ''),
      parameters: schema(
        {
          action: { type: 'string', enum: actions },
          path: tasks
            ? { type: 'string', description: '运行代码文件用相对路径。npm_run 不传此字段。' }
            : word,
          ...(tasks
            ? {
                script: {
                  ...word,
                  description: '仅 npm_run 使用，只填 project_tasks 返回的一个完整任务名。',
                },
              }
            : {}),
        },
        ['action'],
      ),
      async prepare(args, ctx) {
        current(ctx)
        if (args.action !== 'npm_run' && (args.path === '' || args.script !== undefined))
          throw Error('请按所选操作填写参数。script 仅用于 npm_run，文件路径不能为空。')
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
        } else if (args.action === 'npm_run') {
          if (!tasks) throw Error('只能在原电脑按名称选择项目任务。')
          if (!rootTaskPath(args.path))
            throw Error('没有运行。npm_run 只在根目录执行。请去掉 path 字段，只提交 action 和 script。')
          prepared = await tasks.prepare(args.script, ctx)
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
        if (action.type === 'native' && action.plan.command.program === 'npm') {
          const task = action.plan.task
          if (
            !tasks ||
            ctx.mode !== 'execute' ||
            !task ||
            _args.action !== 'npm_run' ||
            !rootTaskPath(_args.path) ||
            _args.script !== task.name
          )
            throw Error('请重新核对任务。')
          tasks.current(ctx)
          const files = workspace.getState().files
          const result = await workspace.run(action, ctx.signal).catch((error) => {
            throw taskError(error)
          })
          tasks.current(ctx)
          const text = taskReceipt(task, result, action.plan.taskRoot, files, ctx.outputChars)
          const reference = task.fingerprint
            ? 'check:' + task.fingerprint + ':' + result.requestId
            : result.requestId
          const taskFiles = await capture(
            workspace,
            lease,
            ctx,
            reference,
            text,
            () => tasks.current(ctx),
            files,
          ).catch(() => undefined)
          tasks.current(ctx)
          return {
            ok: result.status === 'finished' && result.exitCode === 0,
            reference,
            text,
            ...(taskFiles ? { taskFiles } : {}),
          }
        }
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
