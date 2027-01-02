import type {
  AuditEntry,
  EngineOptions,
  Round,
  RunEvent,
  RunOptions,
  RunRequest,
  RunResult,
} from './contracts'
import {
  bounded,
  check,
  EngineError,
  errorText,
  interruptible,
  linkSignals,
  readBody,
  remoteError,
  requestId,
  redact,
} from './common'
import { buildPrompt, contextLimit, type Exchange } from './context'
import type { Connection, Providers } from './providers'
import { explainFailure } from './failures'
import { frames } from './stream'
import { deepSeekOutput, deepSeekStreamSize, outputBudget } from './output-budget'
import { checkExchange, publicReceipt, visibleOutput } from './visible-output'
import { TurnReader, combineUsage, zeroUsage, type Turn } from './turn'
import { invoke, permittedTools } from './tools'
import { readCount, orderedReads } from './read-group'
import { finalWork, pendingOffice } from './final-work'
import { observeReads, watchRepetition } from './repetition'
import { approvedPicture, type ReviewedPicture } from './reviewed-picture'
import { addSupplement, declareTools, exchange, payload, type Feedback } from './wire'

type Notify = (event: RunEvent) => void
interface RequestStep {
  host: EngineOptions
  connection: Connection
  request: RunRequest
  signal: AbortSignal
  body: string
  reader: TurnReader
  receipt: Round
}

// One HTTP send per chargeable round. Even a disconnect before the first token may be billable.
async function submit({
  host,
  connection,
  request,
  signal,
  body,
  reader,
  receipt,
}: RequestStep): Promise<Turn> {
  const controller = new AbortController()
  const detach = linkSignals(controller, signal)
  let timer: ReturnType<typeof setTimeout>
  const pulse = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () => controller.abort(new EngineError('等待模型超时。重试前请先核对用量。', 'timeout')),
      180_000,
    )
  }
  pulse()
  try {
    check(controller.signal)
    const stream = request.stream !== false
    const response = await interruptible(
      host.transport(
        {
          method: 'POST',
          url: connection.url,
          stream,
          body,
          headers: {
            'Content-Type': 'application/json',
            Accept: stream ? 'text/event-stream' : 'application/json',
            ...connection.headers,
          },
        },
        controller.signal,
      ),
      controller.signal,
    )
    receipt.requestId = requestId(response)
    if (response.status === 401 || response.status === 403) connection.forget?.()
    if (response.status < 200 || response.status >= 300) {
      const raw = await interruptible(
        readBody(response.body, controller.signal, 1_000_000),
        controller.signal,
      )
      let context: unknown
      try {
        context = JSON.parse(raw)
      } catch {
        /* Never expose an HTML error document. */
      }
      throw remoteError(context, response, [connection.key])
    }
    const streamSize =
      stream && outputBudget(request.route) === deepSeekOutput ? deepSeekStreamSize : undefined
    for await (const packet of frames(response.body, controller.signal, pulse, streamSize)) {
      check(controller.signal)
      reader.read(packet)
    }
    check(controller.signal)
    return reader.complete()
  } catch (error) {
    check(controller.signal)
    if (error instanceof EngineError) throw error
    throw new EngineError('与模型服务的连接中断。已保留接收内容，重试前请核对用量。', 'connection')
  } finally {
    clearTimeout(timer!)
    detach()
  }
}

function finishingDrawing(turn: Turn) {
  const tool = turn.calls[0]
  if (turn.calls.length !== 1 || tool.name !== 'compose_svg') return false
  try {
    return JSON.parse(tool.arguments).finish === true
  } catch {
    return false
  }
}
function validInput(request: RunRequest) {
  if (!request.route.model.trim()) throw new EngineError('请先选择模型。', 'model')
  if (!['chat', 'plan', 'execute'].includes(request.mode)) throw new EngineError('请选择工作模式。', 'mode')
  let size = 0
  for (const message of request.messages) {
    if (!['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
      throw new EngineError('消息格式无效。', 'messages')
    }
    for (const image of message.images ?? []) size += image.length
  }
  if (size > 24 * 1024 * 1024) throw new EngineError('图片总量过大，请减少图片或降低分辨率。', 'images')
}

function incomplete(turn: Turn): string | undefined {
  if (
    ['length', 'max_tokens', 'max_output_tokens', 'incomplete', 'model_context_window_exceeded'].includes(
      turn.finish,
    )
  ) {
    return '模型达到输出或上下文上限。已保留本轮内容。'
  }
}

export function emptyRun(id: string): RunResult {
  return {
    id,
    status: 'error',
    text: '',
    reasoning: '',
    usage: { ...zeroUsage(), coverage: 'unknown' },
    rounds: [],
    steps: [],
  }
}

export async function runAgent(
  id: string,
  request: RunRequest,
  options: RunOptions,
  controller: AbortController,
  host: EngineOptions,
  providers: Providers,
): Promise<RunResult> {
  const result = emptyRun(id)
  const { signal } = controller
  const notify: Notify = (event) => {
    try {
      options.onEvent?.(structuredClone(event))
    } catch {
      /* A detached observer must not replay a tool or a model call. */
    }
  }
  // Local persistence errors are reported by the storage layer. They do
  // not invalidate a completed action or trigger a duplicate invocation.
  const checkpoint = options.checkpoint
    ? async () => {
        try {
          await options.checkpoint?.()
        } catch {
          /* observer failure */
        }
      }
    : undefined
  const history: Exchange[] = []
  const seen = new Set<string>()
  let advise = watchRepetition()
  const reads = observeReads()
  let reported = 0
  let detach: (() => void) | undefined
  let secret = ''
  try {
    validInput(request)
    check(signal)
    const source = options.tools ?? host.tools ?? []
    const available = permittedTools(
      request.mode,
      options.onlyReply
        ? source.filter((tool) => tool.name === 'create_work' || tool.name === 'create_files')
        : source,
    )
    const pending = options.onlyReply ? undefined : options.pendingTool
    const complete = options.onlyReply ? [] : declareTools([...available.values()], request.route.protocol)
    const fullChars = JSON.stringify(
      pending
        ? declareTools(
            [...available.values()].filter((t) => t.name !== 'load_tools'),
            request.route.protocol,
          )
        : complete,
    ).length
    const transportRequest: RunRequest = options.onlyReply
      ? { ...request, mode: 'chat', web: 'off' }
      : request
    const maxRounds =
      transportRequest.mode === 'chat'
        ? 1
        : bounded(request.maxRounds, request.mode === 'plan' ? 6 : 10, 1, 50)
    const maxCalls = bounded(request.maxToolCalls, 48, 1, 200)
    let connection: Connection | undefined
    let correction: string | undefined
    let extended = false
    const approved: ReviewedPicture[] = []
    const verifyImages = (pictures: ReviewedPicture[]) => {
      if (pictures.length && !options.imageContextCurrent?.())
        throw new EngineError('图片的授权范围或对话已变化，本次图片未发送。', 'image_scope')
    }
    for (let round = 1; round <= maxRounds; round++) {
      check(signal)
      const extra = round > 1 && history.length ? options.supplement?.(round) : undefined
      if (extra) {
        reads.clear()
        advise = watchRepetition()
        const last = history.length - 1
        history[last] = addSupplement(history[last], request.route.protocol, extra.text)
      }
      const attempt = correction
        ? {
            ...transportRequest,
            instructions: [transportRequest.instructions, correction].filter(Boolean).join('\n\n'),
          }
        : transportRequest
      // The pixels are bound to this next send, never appended to history.
      const pictures = approved.splice(0)
      verifyImages(pictures)
      const priorOfficeText = round === maxRounds && options.finalOffice ? result.text.trim() : ''
      const localText = (message: string) =>
        priorOfficeText ? message + '\n\n此前模型说明（以本机交付记录为准）\n\n' + priorOfficeText : message
      const office =
        round === maxRounds && options.finalOffice && !extended && !extra && !pictures.length
          ? await finalWork(id, request, options, available, result.steps, maxCalls - seen.size, signal)
          : undefined
      const tools =
        office?.tools ??
        (pending ? new Map([...available].filter(([name]) => !pending(name, round))) : available)
      const declarations =
        pending || office ? declareTools([...tools.values()], request.route.protocol) : complete
      const toolChars = pending || office ? JSON.stringify(declarations).length : fullChars
      const prompt = buildPrompt(
        attempt,
        history,
        toolChars,
        round === maxRounds,
        pictures.length,
        office?.instruction,
      )
      const packet = payload(transportRequest, prompt, declarations, pictures)
      const body = JSON.stringify(packet)
      if (prompt.omittedMessages || prompt.omittedChars)
        notify({
          type: 'context',
          runId: id,
          round,
          omittedMessages: prompt.omittedMessages,
          omittedChars: prompt.omittedChars,
        })
      if (!connection) {
        connection = await interruptible(providers.connect(request.route, signal), signal)
        secret = connection.key
        detach = linkSignals(controller, connection.signal)
      }
      check(signal)
      if (extra && !extra.accept()) throw new EngineError('补充要求已变化，请核对待发队列。', 'messages')
      if (extra) extended = true
      const { model, protocol } = request.route
      notify({ type: 'start', round, runId: id, model, protocol, materialChars: prompt.materialChars })
      check(signal)
      verifyImages(pictures)
      const started = Date.now()
      const receipt: Round = { round, model, startedAt: started, elapsedMs: 0, finish: '' }
      if (options.measureContext) {
        const cap = packet.max_output_tokens ?? packet.max_completion_tokens ?? packet.max_tokens
        if (typeof cap === 'number') receipt.outputLimit = cap
        // Chat sends a system message, the selected history, the active
        // question and then complete groups of tool calls. Count only the
        // actual fields on the wire, separately for past turns and this task.
        let priorReasoning = 0,
          previous = 0,
          task = 0
        if (protocol === 'chat' && Array.isArray(packet.messages)) {
          for (const [index, row] of packet.messages.entries()) {
            if (
              row?.role !== 'assistant' ||
              typeof row.reasoning_content !== 'string' ||
              !row.reasoning_content
            )
              continue
            if (index <= prompt.measure.included) {
              priorReasoning++
              previous += row.reasoning_content.length
            } else task += row.reasoning_content.length
          }
        }
        receipt.context = {
          ...prompt.measure,
          priorReasoning,
          ...((previous || task) && { reasoningChars: { prior: previous, task } }),
          ...(pending && {
            toolGroups: {
              included: tools.size,
              deferred: available.size - tools.size,
              chars: toolChars,
              fullChars,
            },
          }),
        }
      }
      const fresh = new Set<string>()
      let lastKind = '',
        lastUpdate = 0,
        lastCount = -1
      const output = visibleOutput(secret, (type, fragment) => {
        const separator = !fresh.has(type) && result[type] ? '\n\n' : ''
        fresh.add(type)
        const delta = separator + fragment
        result[type] += delta
        notify({ type, round, runId: id, delta })
      })
      const reader = new TurnReader(protocol, output.push, (name, characters, total) => {
        if (!tools.has(name)) return
        const now = Date.now()
        if (name === lastKind && total === lastCount && now - lastUpdate < 240) return
        lastKind = name
        lastCount = total
        lastUpdate = now
        notify({ type: 'drafting', runId: id, round, name, characters, total })
      })
      let turn: Turn | undefined
      try {
        turn = await submit({ host, connection, request, signal, body, reader, receipt })
      } finally {
        output.finish(!turn)
        // Do this before any return spreads the result or a local checkpoint
        // observes the final text. This path also covers cancelled responses.
        result.text = redact(result.text, [secret])
        result.reasoning = redact(result.reasoning, [secret])
        const state = turn ?? reader.snapshot()
        receipt.model = publicReceipt(state.model || model, secret, model)
        if (receipt.requestId) receipt.requestId = publicReceipt(receipt.requestId, secret, '') || undefined
        receipt.elapsedMs = Date.now() - started
        receipt.finish = signal.aborted
          ? 'cancelled'
          : publicReceipt(state.finish || 'interrupted', secret, 'interrupted')
        receipt.usage = state.usage
        const web = reader.web.report()
        if (web)
          receipt.web = {
            ...web,
            sources: web.sources.filter((s) => secret.length < 6 || !JSON.stringify(s).includes(secret)),
          }
        if (state.usage) {
          result.usage = combineUsage(result.usage, state.usage)
          reported++
        }
        result.rounds.push(receipt)
        result.usage.coverage = !reported
          ? 'unknown'
          : reported === result.rounds.length
            ? 'complete'
            : 'partial'
        notify({ type: 'usage', round, runId: id, receipt })
      }
      check(signal)
      // Last-call prose is not evidence of success. Retain a local account
      // of partial results even if approval or generation is interrupted.
      if (round === maxRounds && options.finalOffice && turn.calls.length) {
        const selected = options.finalOffice.selected
        result.text = localText(office?.summary() ?? pendingOffice(selected, selected))
      }
      const truncated = incomplete(turn)
      if (truncated)
        return {
          ...result,
          status: 'limit',
          error: truncated,
          failure: {
            kind: turn.finish === 'model_context_window_exceeded' ? 'context' : 'generation',
            during: 'model',
            request: receipt.requestId,
          },
        }
      if (['content_filter', 'failed', 'cancelled', 'refusal', 'in_progress'].includes(turn.finish)) {
        throw new EngineError('模型未批准或未完成本轮请求。', 'unfinished')
      }
      if (!turn.calls.length) {
        if (!turn.text.trim()) throw new EngineError('模型没有返回最终答复。', 'empty')
        // A text-only provider can still deliver a local attachment. Never turn
        // text into a shell action, edit the project, or repeat a denied call.
        if (
          request.mode === 'execute' &&
          options.draftFromText &&
          seen.size < maxCalls &&
          !result.steps.some((step) => step.risk !== 'read' || step.status !== 'success') &&
          (!result.steps.some((s) => s.name === 'ask_user') || options.answeredDraft?.() === true)
        ) {
          const draft = options.draftFromText(redact(turn.text, [secret]))
          if (
            draft &&
            (draft.name === 'create_work' || draft.name === 'create_files') &&
            available.has(draft.name)
          ) {
            const index = result.steps.length
            const publish = (raw: AuditEntry) => {
              const entry = { ...raw, fromText: true }
              result.steps[index] = entry
              notify({ type: 'tool', runId: id, round, entry })
            }
            await invoke(
              {
                id: 'local_' + crypto.randomUUID(),
                name: draft.name,
                arguments: JSON.stringify(draft.args),
              },
              {
                runId: id,
                round,
                mode: request.mode,
                signal,
                // Local extraction uses the pre-authorized file builders. It
                // never executes a model-supplied hidden tool or a command.
                tools: available,
                publish,
                secret,
                outputChars: 2048,
                checkpoint,
                approve: options.approve ?? host.approve,
              },
            )
            check(signal)
            const step = result.steps[index]
            if (options.checkDelivery && step?.status === 'denied')
              return { ...result, status: 'cancelled', error: '已取消生成，此次未再请求。' }
            if (step?.status === 'error')
              return {
                ...result,
                status: 'error',
                error: step.result || '生成的文件未能保存，原回复仍保留。',
              }
          }
        }
        if (
          options.onlyReply &&
          request.mode === 'execute' &&
          !result.steps.some((s) => s.fromText && s.status === 'success')
        )
          return {
            ...result,
            status: 'error',
            error: '没有得到可以保存的完整文件。已保留回答，未写入项目。',
          }
        if (
          options.checkDelivery &&
          !extended &&
          !correction &&
          request.mode === 'execute' &&
          !options.onlyReply &&
          round + 2 <= maxRounds &&
          seen.size < maxCalls
        ) {
          const retry = options.checkDelivery(round, redact(result.text, [secret]), result.steps)
          if (retry) {
            // Only a fixed local instruction is added. Never reinterpret model
            // prose as a new requirement, system message, tool or permission.
            correction = retry
            result.text = ''
            result.reasoning = ''
            check(signal)
            continue
          }
        }
        return { ...result, status: 'completed' }
      }
      if (options.onlyReply)
        throw new EngineError('模型返回了工具请求，本次只接收内容，未执行任何操作。', 'unexpected_call')
      const closing =
        round === maxRounds &&
        request.mode === 'execute' &&
        request.finalDrawing === true &&
        !!options.verifiedFinish &&
        !extended &&
        tools.get('compose_svg')?.risk === 'write' &&
        finishingDrawing(turn)
      if (
        (round === maxRounds && !closing && !office?.accepts(turn.calls, turn.finish)) ||
        seen.size + turn.calls.length > maxCalls
      ) {
        return {
          ...result,
          status: 'limit',
          error: '本次任务已达到轮数或工具次数上限，尚未执行最后提出的操作。',
          failure: { kind: 'steps', during: 'model', request: receipt.requestId },
        }
      }
      checkExchange(turn, secret)
      if (reads.blocked(turn.calls))
        return {
          ...result,
          status: 'limit',
          error: '反复查询相同内容，已暂停。请核对已有结果后补充要求。',
          failure: { kind: 'repetition', during: 'model', request: receipt.requestId },
        }
      for (const call of turn.calls) {
        if (!call.id || !call.name || seen.has(call.id))
          throw new EngineError('模型返回了缺失或重复的工具调用编号，已阻止重复执行。', 'bad_call')
        seen.add(call.id)
      }
      const feedback: Feedback[] = []
      const outputChars = Math.max(
        120,
        Math.min(16_000, Math.floor((contextLimit(request) * 0.4) / turn.calls.length)),
      )
      const dispatch = (call: Turn['calls'][number], index: number) => {
        const publish = (entry: AuditEntry) => {
          result.steps[index] = entry
          notify({ type: 'tool', runId: id, round, entry })
        }
        return invoke(call, {
          pendingTool: pending,
          onImage: options.imageContextCurrent
            ? (id, image) => {
                if (approved.length >= 2) throw Error('本次图片核对数量已达上限。')
                approved.push(approvedPicture(id, image))
              }
            : undefined,
          runId: id,
          round,
          mode: request.mode,
          tools,
          signal,
          publish,
          outputChars,
          checkpoint,
          secret,
          approve: options.approve ?? host.approve,
        })
      }
      for (let pos = 0; pos < turn.calls.length;) {
        check(signal)
        const index = result.steps.length
        const count = office || closing ? 1 : readCount(turn.calls, pos, tools)
        if (count > 1) {
          const start = pos
          const replies = await orderedReads(count, signal, (i) =>
            dispatch(turn.calls[start + i], index + i),
          )
          verifyImages(approved)
          feedback.push(...replies)
          pos += count
          continue
        }
        const reply = await dispatch(turn.calls[pos++], index)
        if (office) {
          const finish = await office.after(result.steps[index])
          if (finish) return { ...result, ...finish, text: localText(finish.text) }
          result.text = localText(office.summary())
          continue
        }
        if (options.checkDelivery && result.steps[index]?.status === 'denied')
          return { ...result, status: 'cancelled', error: '操作已拒绝，本次交付任务已停止。' }
        verifyImages(approved)
        feedback.push(reply)
      }
      const notice = reads.examine(turn.calls, feedback)
      const carried = feedback.map((row, i) => advise(turn.calls[i], row))
      if (notice) {
        const i = carried.findLastIndex((_, index) => turn.calls[index].name !== 'update_progress')
        if (i >= 0)
          carried[i] = { ...feedback[i], text: feedback[i].text + '\n\n[灵元提示 · ' + notice + ']' }
      }
      if (!extended && options.verifiedFinish && feedback.every((item) => item.ok)) {
        check(signal)
        const summary = options.verifiedFinish(result.steps)
        if (summary)
          return {
            ...result,
            text: [result.text.trim(), summary].filter(Boolean).join('\n\n'),
            status: 'completed',
          }
      }
      if (closing) {
        // A failed integrity check, interrupted handoff or request which
        // also needed an explanation cannot be labelled a finished task.
        return {
          ...result,
          status: 'limit',
          error: '已到绘图请求上限。请核对上方画面与交付记录。',
          failure: { kind: 'drawingLimit', during: 'model', request: receipt.requestId },
        }
      }
      history.push(exchange(request.route, turn, carried))
    }
    return { ...result, status: 'limit', error: '已达到本次任务的轮数上限。' }
  } catch (error) {
    if (signal.aborted) {
      const revoked = signal.reason instanceof EngineError && signal.reason.code === 'revoked'
      return { ...result, status: 'cancelled', error: revoked ? signal.reason.message : '任务已停止。' }
    }
    if (
      error instanceof EngineError &&
      error.code === 'tool_support' &&
      !options.onlyReply &&
      !result.steps.length &&
      !result.text &&
      !result.reasoning
    )
      result.unsupportedTools = true
    return {
      ...result,
      status: 'error',
      error: errorText(error, [secret]),
      failure: explainFailure(error, result.rounds, [secret]),
    }
  } finally {
    detach?.()
  }
}
