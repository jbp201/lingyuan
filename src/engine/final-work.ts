import { check } from './common'
import type { AuditEntry, OfficeFormat, RunOptions, RunRequest, Tool } from './contracts'
import { previewArguments } from './tools'
import type { FunctionCall } from './turn'

const names = { document: 'Word', sheet: 'Excel', slides: 'PPT', pdf: 'PDF' }
const label = (items: readonly OfficeFormat[]) => items.map((kind) => names[kind]).join('、')
const same = (a: readonly OfficeFormat[], b?: readonly OfficeFormat[]) =>
  !!b && a.length === b.length && a.every((kind, i) => kind === b[i])

/** A last-turn tool proposal may include an unearned success claim. Only
 * state which receipts were actually verified, never assert file contents. */
export function pendingOffice(selected: readonly OfficeFormat[], missing: readonly OfficeFormat[]) {
  const prior = selected.filter((k) => !missing.includes(k))
  return [
    prior.length ? '已保留 ' + label(prior) + ' 的生成回执。' : '',
    '尚未核实 ' + label(missing) + ' 的完整交付，请先查看本轮操作和作品。',
  ].join('')
}

/** Narrow the already available tool. Nothing supplied by the provider can
 * opt in, declare another tool or turn a previous denial back into a grant. */
export async function finalWork(
  id: string,
  request: RunRequest,
  options: RunOptions,
  tools: ReadonlyMap<string, Tool>,
  steps: readonly AuditEntry[],
  capacity: number,
  signal: AbortSignal,
) {
  const gate = options.finalOffice
  const original = tools.get('create_work')
  if (
    !gate ||
    gate.run !== id ||
    request.id !== id ||
    gate.limit !== request.maxRounds ||
    request.mode !== 'execute' ||
    (request.web && request.web !== 'off') ||
    request.finalDrawing ||
    options.verifiedFinish ||
    options.onlyReply ||
    !options.checkDelivery ||
    !options.approve ||
    options.pendingTool ||
    original?.name !== 'create_work' ||
    original.risk !== 'write' ||
    !original.prepare
  )
    return
  const selected = [...gate.selected]
  const fields = original.parameters.properties as Record<string, Record<string, unknown>> | undefined
  const kinds = fields?.kind?.enum
  if (
    !fields ||
    !Array.isArray(kinds) ||
    !selected.length ||
    selected.length > 4 ||
    new Set(selected).size !== selected.length ||
    selected.some((k) => !Object.hasOwn(names, k) || !kinds.includes(k))
  )
    return

  // Even a corrupt or stale platform result cannot widen the set of writes.
  const seen = new Set<string>()
  const delivered = new Set<OfficeFormat>()
  for (const s of steps) {
    if (s.interrupted || s.fromText || s.status !== 'success' || s.decision === 'denied') return
    if (s.name !== 'create_work') {
      if (
        s.risk !== 'read' ||
        s.decision ||
        !['calculate', 'local_time', 'read_material', 'update_progress', 'check_office'].includes(s.name)
      )
        return
      continue
    }
    const kind = s.args.kind as OfficeFormat
    if (
      s.risk !== 'write' ||
      s.decision !== 'allowed' ||
      !selected.includes(kind) ||
      delivered.has(kind) ||
      !s.reference?.startsWith('studio:') ||
      seen.has(s.reference)
    )
      return
    seen.add(s.reference)
    delivered.add(kind)
  }
  const required = selected.filter((k) => !delivered.has(k))
  if (!required.length || required.length > capacity) return
  const verify = async (expected: readonly OfficeFormat[], executing?: string) => {
    check(signal)
    const live = await gate.check(steps, signal, executing).catch(() => undefined)
    check(signal)
    return same(expected, live)
  }
  if (!(await verify(required))) return
  let missing = required
  const permitted = new Map<string, OfficeFormat>()
  const reject = '目标、权限或已生成的作品已变化，未继续生成。'
  const only: Tool = {
    ...original,
    parameters: {
      ...original.parameters,
      properties: { ...fields, kind: { ...fields.kind, enum: required } },
    },
    async prepare(args, ctx) {
      if (permitted.get(ctx.callId) !== args.kind || !(await verify(missing))) throw Error(reject)
      return original.prepare!(args, ctx)
    },
    async execute(args, ctx) {
      // invoke has finished this call's one ordinary approval and persisted
      // its running event. The user may have edited a work during review.
      const active = steps.at(-1)
      if (
        active?.id !== ctx.callId ||
        active.status !== 'running' ||
        active.decision !== 'allowed' ||
        permitted.get(ctx.callId) !== args.kind ||
        !(await verify(missing, ctx.callId))
      )
        throw Error(reject)
      return original.execute(args, ctx)
    },
  }
  function summary() {
    return pendingOffice(selected, missing)
  }
  return {
    tools: new Map([[only.name, only]]),
    instruction:
      '这是最后一次模型请求。还缺以下办公格式 ' +
      JSON.stringify(required) +
      '。若内容齐备，只调用 create_work，一次提交全部缺项，每种恰好一份。不得重做已有成果，不要提前声称成功。否则仅用文字如实总结，不调用工具。',
    summary,
    accepts(calls: readonly FunctionCall[], finish: string) {
      if (
        !['tool_calls', 'function_call', 'completed', 'tool_use', 'stop'].includes(finish) ||
        calls.length !== required.length
      )
        return false
      const rest = new Set(required)
      try {
        for (const call of calls) {
          if (call.name !== 'create_work' || !call.id || permitted.has(call.id)) return false
          const args = previewArguments(call, only)
          const kind = args.kind as OfficeFormat
          if (
            !rest.delete(kind) ||
            typeof args.title !== 'string' ||
            !args.title.trim() ||
            typeof args.content !== 'string' ||
            !args.content.trim() ||
            (kind !== 'slides' && args.page_count !== undefined)
          )
            return false
          permitted.set(call.id, kind)
        }
        return rest.size === 0
      } catch {
        return false
      }
    },
    async after(step: AuditEntry) {
      const kind = permitted.get(step.id)
      if (step.status === 'denied' || step.status === 'cancelled')
        return {
          status: 'cancelled' as const,
          text: summary(),
          error:
            step.status === 'denied'
              ? '已拒绝生成' + (kind ? ' ' + names[kind] : '') + '，本轮已停止。'
              : '任务已停止。',
        }
      if (
        !kind ||
        step.args.kind !== kind ||
        step.status !== 'success' ||
        step.decision !== 'allowed' ||
        step.risk !== 'write' ||
        !step.reference?.startsWith('studio:') ||
        seen.has(step.reference)
      )
        return {
          status: 'error' as const,
          text: summary(),
          error: (kind ? names[kind] + ' ' : '有文件') + '未能确认生成，已停止本批。',
        }
      const next = missing.filter((k) => k !== kind)
      if (!(await verify(next))) {
        const issued = selected.filter((k) => !next.includes(k))
        return {
          status: 'error' as const,
          text:
            '已保留 ' +
            label(issued) +
            ' 的生成记录，请逐一核对当前版本。' +
            (next.length ? '尚未执行 ' + label(next) + '。' : ''),
          error: '保存版本或回执未能核对，已停止本批。',
        }
      }
      seen.add(step.reference)
      missing = next
      if (!missing.length)
        return {
          status: 'completed' as const,
          text: '已在本机生成 ' + label(selected) + '。已核对生成回执和保存版本，请打开作品确认内容。',
        }
    },
  }
}
