import type {
  Approve,
  AuditEntry,
  Mode,
  Tool,
  ToolArgs,
  ToolContext,
  ToolPreview,
  ToolRisk,
} from './contracts'
import { check, EngineError, errorText, interruptible, object, redact, str, strings } from './common'
import { clip } from './context'
import { mcpOperation } from '../mcp/names'
import type { FunctionCall } from './turn'
import type { Feedback } from './wire'

const toolName = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/

export function permittedTools(mode: Mode, supplied: readonly Tool[]): Map<string, Tool> {
  const allowed = new Map<string, Tool>()
  if (mode === 'chat') return allowed
  for (const tool of supplied) {
    if (mode === 'plan' && tool.risk !== 'read') continue
    if (!toolName.test(tool.name) || allowed.has(tool.name))
      throw new EngineError('工具名称无效或重复。', 'tools')
    if (!['read', 'write', 'command', 'external'].includes(tool.risk))
      throw new EngineError('未声明工具权限。', 'tools')
    allowed.set(tool.name, tool)
  }
  return allowed
}

// Check common structural constraints before any platform preparation. A tool still owns
// domain-specific checks such as the workspace boundary and the file's current version.
function validate(value: unknown, schema: ToolArgs, path: string): void {
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  const accepted = typeof schema.type === 'string' ? [schema.type] : strings(schema.type)
  if (
    accepted.length &&
    !accepted.includes(type) &&
    !(accepted.includes('integer') && Number.isSafeInteger(value))
  ) {
    throw new Error(`${path} 需要 ${accepted.join(' / ')} 类型。`)
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value))
    throw new Error(path + ' 不在允许值列表中。')
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) ||
      (typeof schema.minimum === 'number' && value < schema.minimum) ||
      (typeof schema.maximum === 'number' && value > schema.maximum))
  )
    throw new Error(path + ' 超出数值范围。')
  if (
    typeof value === 'string' &&
    ((typeof schema.minLength === 'number' && value.length < schema.minLength) ||
      (typeof schema.maxLength === 'number' && value.length > schema.maxLength))
  )
    throw new Error(path + ' 长度不符合要求。')
  if (Array.isArray(value)) {
    if (
      (typeof schema.minItems === 'number' && value.length < schema.minItems) ||
      (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
    )
      throw new Error(path + ' 数量不符合要求。')
    if (schema.items) value.forEach((item, i) => validate(item, object(schema.items), `${path}[${i}]`))
  } else if (type === 'object') {
    const properties = object(schema.properties)
    const args = object(value)
    for (const key of strings(schema.required)) {
      if (!Object.hasOwn(args, key)) throw new Error(`缺少参数 ${path}.${key}。`)
    }
    for (const [key, item] of Object.entries(args)) {
      if (Object.hasOwn(properties, key)) validate(item, object(properties[key]), path + '.' + key)
      else if (schema.additionalProperties === false) throw new Error(`未知参数 ${path}.${key}。`)
    }
  }
}

function argumentsFor(call: FunctionCall): ToolArgs {
  let value: unknown
  try {
    value = JSON.parse(call.arguments || '{}')
  } catch {
    throw new Error('工具参数不是完整的 JSON 对象。')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('工具参数需要一个对象。')
  return object(value)
}

/** Validate the whole last Office batch before the first approval. invoke()
 * still parses, audits and validates the actual call independently. */
export function previewArguments(call: FunctionCall, tool: Tool) {
  const args = argumentsFor(call)
  validate(args, tool.parameters, 'input')
  return args
}

function auditArguments(args: ToolArgs, secret: string): ToolArgs {
  const serialized = JSON.stringify(args, (key, value: unknown) => {
    if (/^(?:api_?key|password|cookie|authorization|access_?token|refresh_?token)$/i.test(key))
      return '[已隐藏]'
    return typeof value === 'string' ? clip(redact(value, [secret]), 4096) : value
  })
  return serialized.length > 32_768 ? { preview: clip(serialized, 2048) } : object(JSON.parse(serialized))
}

export interface Invocation {
  onImage?: (callId: string, image: string) => void
  runId: string
  round: number
  mode: Mode
  signal: AbortSignal
  tools: Map<string, Tool>
  pendingTool?: (name: string, round: number) => boolean
  approve?: Approve
  publish: (entry: AuditEntry) => void
  checkpoint?: () => Promise<void>
  outputChars: number
  secret: string
}

export async function invoke(call: FunctionCall, env: Invocation): Promise<Feedback> {
  const { signal, round, mode, runId, publish, secret } = env
  const tool = env.tools.get(call.name)
  const risk: ToolRisk = tool?.risk ?? 'external'
  let proposal: ToolPreview | undefined
  const dispose = (value?: ToolPreview) => {
    if (value?.dispose)
      void Promise.resolve()
        .then(value.dispose)
        .catch(() => undefined)
  }
  const entry: AuditEntry = {
    round,
    id: call.id,
    name: call.name,
    args: {},
    risk,
    startedAt: Date.now(),
    status: 'pending',
    summary: call.name,
  }
  const safe = (value: string) => redact(value, [secret])
  const confirmed: { accepting: boolean; receipt?: { text: string; reference: string } } = {
    accepting: false,
  }
  const finish = (status: AuditEntry['status'], value: string): Feedback => {
    const text = clip(safe(value), env.outputChars, ' …[工具返回已缩短，可用更小范围继续读取]')
    entry.status = status
    entry.result =
      call.name === 'read_material' && status === 'success'
        ? '已返回本轮材料的查阅结果。'
        : clip(text, 4096)
    entry.endedAt = Date.now()
    publish({ ...entry })
    return {
      id: entry.id,
      text,
      ok: status === 'success',
      summary: clip(`${entry.name} · ${status} · ${entry.summary}`, 280),
    }
  }
  try {
    check(signal)
    if (!tool)
      return finish(
        'error',
        env.pendingTool?.(call.name, round)
          ? '该工具尚未在此轮加载，未执行。请通过 load_tools 准备对应组，等下一轮看到正式声明后再调用。'
          : '当前模式没有此工具，请改用已列出的工具或直接回答。',
      )
    const args = argumentsFor(call)
    entry.args =
      call.name === 'read_material' || mcpOperation(call.name) ? {} : auditArguments(args, secret)
    validate(args, tool.parameters, 'input')
    const context: ToolContext = {
      signal,
      runId,
      mode,
      round,
      callId: call.id,
      outputChars: env.outputChars,
    }
    if (tool.prepare) {
      const pending = tool.prepare(structuredClone(args), context)
      proposal = await interruptible(pending, signal).catch((error) => {
        if (signal.aborted) void pending.then(dispose, () => undefined)
        throw error
      })
    }
    check(signal)
    entry.summary = clip(safe(proposal?.summary || call.name), 512)
    if (call.name === 'read_image' && (!env.onImage || risk !== 'read' || !proposal?.confirmRead))
      return finish('error', '当前对话无法核对项目图片，未读取。')
    if (risk !== 'read' || proposal?.confirmRead) {
      publish({ ...entry })
      check(signal)
      const decision = env.approve
        ? await interruptible(
            env.approve(
              {
                runId,
                round,
                risk,
                summary: entry.summary,
                id: entry.id,
                name: entry.name,
                args: structuredClone(entry.args),
                detail: proposal?.detail ? safe(proposal.detail) : undefined,
              },
              signal,
            ),
            signal,
          )
        : false
      check(signal)
      const allowed = decision === true || (typeof decision === 'object' && decision?.allow === true)
      entry.decision = allowed ? 'allowed' : 'denied'
      entry.decisionAt = Date.now()
      if (typeof decision === 'object' && decision?.note) entry.note = clip(safe(decision.note), 500)
      if (!allowed) return finish('denied', '未获得本次操作授权，未执行。' + (entry.note ?? ''))
    }
    entry.status = 'running'
    publish({ ...entry })
    // A power loss after the side effect but before its receipt should be
    // seen as uncertain, never as a pristine, unapproved request.
    if (risk !== 'read' && env.checkpoint) await interruptible(env.checkpoint(), signal)
    check(signal)
    // Do not create another step, publish a second success, or grant this
    // hook to prepare, reads, arbitrary writes or a late completion.
    const execution: ToolContext = { ...context, prepared: proposal?.prepared }
    if (
      call.name === 'edit_files' &&
      tool.name === call.name &&
      risk === 'write' &&
      entry.decision === 'allowed' &&
      execution.prepared &&
      typeof execution.prepared === 'object' &&
      'runId' in execution.prepared &&
      execution.prepared.runId === runId
    ) {
      confirmed.accepting = true
      execution.written = (receipt) => {
        if (
          !confirmed.accepting ||
          confirmed.receipt ||
          signal.aborted ||
          entry.endedAt !== undefined ||
          !receipt ||
          typeof receipt.text !== 'string' ||
          receipt.text.length > 4096 ||
          typeof receipt.reference !== 'string' ||
          !/^[A-Za-z0-9_-]{1,160}$/.test(receipt.reference)
        )
          return
        confirmed.receipt = { text: receipt.text, reference: receipt.reference }
      }
    }
    const result = await interruptible(tool.execute(args, execution), signal)
    confirmed.accepting = false
    if (
      confirmed.receipt &&
      (typeof result === 'string' ||
        result.ok === false ||
        result.reference !== confirmed.receipt.reference ||
        !result.text)
    ) {
      entry.reference = safe(confirmed.receipt.reference)
      return finish('success', confirmed.receipt.text)
    }
    if (typeof result === 'string') return finish('success', result)
    if (result.image !== undefined && result.ok !== false) {
      if (
        call.name !== 'read_image' ||
        !env.onImage ||
        entry.decision !== 'allowed' ||
        !proposal?.confirmRead
      )
        return finish('error', '没有收到本次图片确认，未发送图片。')
      check(signal)
      env.onImage(call.id, result.image)
    }
    // Search binds each result file to its full saved version. The reference
    // remains local to the audit entry, never in Feedback or the model request.
    if (result.reference)
      entry.reference = clip(safe(result.reference), call.name === 'search_files' ? 3072 : 512)
    // Keep the optional proof out of both the model result and the check:
    // reference. The latter still identifies a retest of the same task.
    if (
      call.name === 'run_project' &&
      tool.name === call.name &&
      args.action === 'npm_run' &&
      mode === 'execute' &&
      risk === 'command' &&
      entry.decision === 'allowed' &&
      entry.reference === result.reference &&
      entry.reference &&
      result.taskFiles
    ) {
      const { project, binding, versions } = result.taskFiles
      const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/iu.test(v)
      if (
        digest(project) &&
        digest(binding) &&
        Array.isArray(versions) &&
        versions.length > 0 &&
        versions.length <= 10 &&
        versions.every((v) => v === null || digest(v))
      )
        entry.taskFiles = { project, binding, versions: [...versions] }
    }
    return finish(result.ok === false ? 'error' : 'success', str(result.text))
  } catch (error) {
    confirmed.accepting = false
    if (confirmed.receipt && entry.endedAt === undefined) {
      entry.reference = safe(confirmed.receipt.reference)
      const saved = finish('success', confirmed.receipt.text)
      // A stopped run cannot request another model round. Keep its one
      // successful write receipt in the local audit all the same.
      check(signal)
      return saved
    }
    if (signal.aborted) {
      finish(
        'cancelled',
        entry.status === 'running' ? '已停止等待，请核对工具实际执行状态。' : '已取消，未执行。',
      )
      check(signal)
    }
    return finish('error', errorText(error, [secret]))
  } finally {
    dispose(proposal)
    if (
      env.checkpoint &&
      !signal.aborted &&
      entry.endedAt &&
      (entry.decision || (entry.name === 'update_progress' && entry.status === 'success'))
    )
      await env.checkpoint()
  }
}
