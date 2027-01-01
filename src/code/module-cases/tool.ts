import type { ApprovalRequest, Tool, ToolArgs, ToolContext, ToolPreview } from '../../engine/contracts'
import type { CodeWorkspace, LocalCommand } from '../workspace'
import { relativeName } from '../files'
import { scriptKind } from '../isolated'
import { describe, specification, summary } from './cases'
import { caseAction, description, localReview, reviewTitle, withCases } from './schema'

type Review = Omit<ApprovalRequest, 'args'>
type Gate = {
  workspace: CodeWorkspace
  thread: string
  runId: string
  round: number
  callId: string
  alive: () => boolean
  action: Extract<LocalCommand, { type: 'isolated' }>
  approved: boolean
}
const waiting = new Map<string, Gate>()
const expired = () => Error('本机用例核对已失效，没有继续运行。')
export function waitingCase(a: Review, thread: string) {
  const gate = waiting.get(a.runId)
  return gate &&
    localReview(a) &&
    gate.thread === thread &&
    a.id === gate.callId &&
    a.round === gate.round &&
    gate.alive()
    ? gate
    : undefined
}
export function confirmCase(gate: Gate) {
  if (gate.approved || waiting.get(gate.runId) !== gate || !gate.alive()) return false
  gate.approved = true
  return true
}

function addCases(original: Tool, workspace: CodeWorkspace, thread: string, current: () => boolean): Tool {
  const lease = workspace.project!.lease
  const tokens = new WeakMap<object, { gate: Gate; signature: string }>()
  const closed = new Set<string>()
  const forCase = (args: ToolArgs) => {
    if (args.action === caseAction) return true
    if (args.cases !== undefined || args.exportName !== undefined)
      throw Error('cases 和 exportName 只能与 module_cases 一起使用。')
    return false
  }
  return {
    ...original,
    description: original.description + description,
    parameters: withCases(original.parameters),
    async prepare(args, ctx): Promise<ToolPreview> {
      if (!forCase(args)) return original.prepare!(args, ctx)
      const alive = () =>
        ctx.mode === 'execute' && !ctx.signal.aborted && current() && workspace.project?.lease === lease
      if (!alive() || closed.has(ctx.runId) || waiting.has(ctx.runId)) throw expired()
      if (
        typeof args.path !== 'string' ||
        Object.keys(args).some((key) => !['path', 'exportName', 'cases', 'action'].includes(key))
      )
        throw Error('本机模块用例只接受 path、exportName 和 cases。')
      const path = relativeName(args.path.replace(/^\.[\\/]/, ''))
      const kind = scriptKind(path)
      if ((kind !== 'javascript' && kind !== 'typescript') || /[\p{Cf}\p{Cs}]/u.test(path))
        throw Error('请指定项目内的 JS 或 TS 模块。')
      const spec = specification(args.exportName, args.cases)
      let action: LocalCommand
      try {
        if (workspace.isDirty(path)) throw expired()
        const file = await workspace.read(path, lease)
        if (!alive() || file.path !== path) throw expired()
        action = await workspace.prepareModules(file, ctx.signal, ctx.runId, lease)
      } catch {
        ctx.signal.throwIfAborted()
        throw Error('无法准备保存版快照，未运行。请检查入口与相对依赖是否已保存且能在内置环境转译。')
      }
      if (!alive() || waiting.has(ctx.runId) || action.type !== 'isolated' || !action.bundle)
        throw expired()
      const gate: Gate = {
        workspace,
        thread,
        runId: ctx.runId,
        round: ctx.round,
        callId: ctx.callId,
        alive,
        action: { ...action, checks: { spec, thread, active: alive } },
        approved: false,
      }
      const ticket = {}
      tokens.set(ticket, { gate, signature: JSON.stringify(args) })
      waiting.set(ctx.runId, gate)
      return {
        summary: reviewTitle,
        prepared: ticket,
        dispose() {
          if (!gate.approved) closed.add(gate.runId)
          tokens.delete(ticket)
          if (waiting.get(gate.runId) === gate) waiting.delete(gate.runId)
        },
      }
    },
    async execute(args, ctx) {
      if (!forCase(args)) return original.execute(args, ctx)
      const ticket = ctx.prepared
      if (!ticket || typeof ticket !== 'object') throw expired()
      const issued = tokens.get(ticket)
      tokens.delete(ticket)
      if (!issued) throw expired()
      const { gate, signature } = issued
      if (
        !gate.approved ||
        !gate.alive() ||
        waiting.get(gate.runId) !== gate ||
        gate.runId !== ctx.runId ||
        gate.callId !== ctx.callId ||
        gate.round !== ctx.round ||
        ctx.mode !== 'execute' ||
        JSON.stringify(args) !== signature
      )
        throw expired()
      waiting.delete(gate.runId)
      ctx.signal.throwIfAborted()
      return run(workspace, gate, ctx)
    },
  }
}

async function run(workspace: CodeWorkspace, gate: Gate, ctx: ToolContext) {
  let result
  try {
    result = await workspace.run(gate.action, ctx.signal)
  } catch {
    ctx.signal.throwIfAborted()
    throw Error('未能完成本机模块用例。请在编程台查看，不要推断执行结果。')
  }
  ctx.signal.throwIfAborted()
  const row = workspace
    .getState()
    .runs.find((item) => item.id === result.requestId && item.runId === gate.runId)
  if (!gate.alive() || row?.checks?.thread !== gate.thread || row.checks.lease !== workspace.project?.lease)
    throw expired()
  // No source, thrown text, return values or console messages cross the
  // tool boundary, even if a module returns a forged-looking receipt.
  const outcomes = row.checks.outcomes
  const full = describe(outcomes) + '\n仅核对以上用例，实收值留在本机。'
  const max = ctx.outputChars ?? 16000
  return {
    ok:
      result.status === 'finished' &&
      outcomes.length === gate.action.checks!.spec.cases.length &&
      outcomes.every((v) => v.status === 'match'),
    reference: 'module-cases:' + row.id,
    text: full.length <= max ? full : summary(outcomes).slice(0, max),
  }
}

/** Wrap the original declaration before the existing projectAccess filter
 * and execution guards. Older actions keep their original prepare/execute. */
export function caseTools(tools: Tool[], workspace: CodeWorkspace, thread: string, active: () => boolean) {
  return tools.map((tool) =>
    tool.name === 'run_project' && tool.risk === 'command' && tool.prepare
      ? addCases(tool, workspace, thread, active)
      : tool,
  )
}
