import type { Protocol, Usage } from './contracts'
import { WebSources } from './web-sources'
import type { Frame } from './stream'
import { EngineError, num, object, rows, serviceReason, str, type JsonObject } from './common'

export interface FunctionCall {
  id: string
  name: string
  arguments: string
}
export interface Turn {
  text: string
  reasoning: string
  calls: FunctionCall[]
  native: JsonObject[]
  finish: string
  model: string
  usage?: Usage
}
export type StreamField = 'text' | 'reasoning'
export type Emit = (field: StreamField, delta: string) => void

export function zeroUsage(): Usage {
  return { input: 0, output: 0, cached: 0, cacheWrite: 0, reasoning: 0, total: 0 }
}
export function combineUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cached: a.cached + b.cached,
    cacheWrite: (a.cacheWrite ?? 0) + (b.cacheWrite ?? 0),
    reasoning: a.reasoning + b.reasoning,
    total: a.total + b.total,
  }
}
function readUsage(raw: JsonObject, protocol: Protocol): Usage | undefined {
  if (!Object.keys(raw).length) return undefined
  const inputInfo = object(raw.prompt_tokens_details ?? raw.input_tokens_details)
  const outputInfo = object(raw.completion_tokens_details ?? raw.output_tokens_details)
  const counter = inputInfo.cached_tokens ?? raw.prompt_cache_hit_tokens ?? raw.cache_read_input_tokens
  const cached = num(counter)
  const cacheWrite = num(inputInfo.cache_creation_tokens ?? raw.cache_creation_input_tokens)
  const input =
    num(raw.prompt_tokens ?? raw.input_tokens) + (protocol === 'anthropic' ? cached + cacheWrite : 0)
  const output = num(raw.completion_tokens ?? raw.output_tokens)
  return {
    input,
    output,
    cached,
    cacheReported: typeof counter === 'number' && Number.isSafeInteger(counter) && counter >= 0,
    cacheWrite,
    reasoning: num(outputInfo.reasoning_tokens ?? raw.reasoning_tokens),
    total: num(raw.total_tokens) || input + output,
  }
}
function asText(value: unknown): string {
  if (typeof value === 'string') return value
  return rows(value)
    .map((part) => str(part.text) || str(part.refusal))
    .join('')
}

export class TurnReader {
  readonly web = new WebSources()
  private readonly segments = new Map<string, string>()
  private readonly pending = new Map<number, FunctionCall>()
  private liveSlot: number | undefined
  private readonly items = new Map<number, JsonObject>()
  private readonly tokens: JsonObject = {}
  private text = ''
  private reasoning = ''
  private model = ''
  private finish = ''
  private ended = false
  constructor(
    private readonly protocol: Protocol,
    private readonly emit: Emit,
    private readonly preparing?: (name: string, characters: number, total: number) => void,
  ) {}

  private push(field: StreamField, slot: string, value: string, complete = false) {
    if (!value) return
    const key = field + slot
    const previous = this.segments.get(key) ?? ''
    const delta = complete ? (value.startsWith(previous) ? value.slice(previous.length) : '') : value
    if (!delta) return
    this.segments.set(key, previous + delta)
    this[field] += delta
    this.emit(field, delta)
  }
  private call(n: number): FunctionCall {
    this.liveSlot = n
    let row = this.pending.get(n)
    if (!row) {
      row = { id: '', name: '', arguments: '' }
      this.pending.set(n, row)
    }
    return row
  }
  private metadata(data: JsonObject) {
    this.model = str(data.model) || this.model
    Object.assign(this.tokens, object(data.usage))
  }

  read({ data, event }: Frame) {
    if (event === 'done') {
      if (this.protocol === 'chat' && !this.pending.size) this.ended = true
      return
    }
    const type = str(data.type) || event
    if (data.error || type === 'error' || type === 'response.failed' || data.success === false) {
      // A failed stream may still carry billable usage. Keep provider counters
      // on its own receipt without treating partial calls as executable.
      this.metadata(data)
      if (type === 'response.failed') this.metadata(object(data.response))
      const error = object(data.error ?? object(data.response).error)
      throw new EngineError(
        str(error.message) || str(data.message) || str(data.error) || '模型服务中途返回错误。',
        'provider_stream',
        undefined,
        undefined,
        undefined,
        serviceReason(error) ?? serviceReason(data),
      )
    }
    this.metadata(data)
    this.liveSlot = undefined
    switch (this.protocol) {
      case 'chat':
        this.chat(data, event === 'json')
        break
      case 'responses':
        this.responses(type, data)
        break
      case 'anthropic':
        this.anthropic(type, data)
        break
    }
    if (this.liveSlot !== undefined && this.preparing) {
      const call = this.pending.get(this.liveSlot)
      if (call?.name) this.preparing(call.name, call.arguments.length, this.pending.size)
    }
  }

  private chat(data: JsonObject, whole: boolean) {
    const choice = rows(data.choices).find((row) => num(row.index) === 0)
    if (!choice) return
    const chunk = object(choice.delta ?? choice.message)
    this.web.chat(chunk)
    const complete = !!choice.message
    this.push('reasoning', '0', asText(chunk.reasoning_content ?? chunk.reasoning), complete)
    this.push('text', '0', asText(chunk.content) || str(chunk.refusal), complete)
    for (const [i, tool] of rows(chunk.tool_calls).entries()) {
      const call = this.call(num(tool.index, i))
      const fn = object(tool.function)
      call.id = str(tool.id) || call.id
      const name = str(fn.name)
      if (name && name !== call.name) call.name = complete ? name : call.name + name
      if (fn.arguments !== undefined) {
        const value = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments)
        call.arguments = complete ? value : call.arguments + value
      }
    }
    if (choice.finish_reason) {
      this.finish = str(choice.finish_reason)
      this.ended = true
    } else if (whole && complete && !this.pending.size) this.ended = true
  }

  private outputItem(index: number, item: JsonObject) {
    if (!item.type) return
    this.web.response(item)
    this.items.set(index, item)
    const slot = String(index)
    switch (item.type) {
      case 'message':
        this.push('text', slot, asText(item.content), true)
        break
      case 'reasoning':
        this.push('reasoning', slot, asText(item.content) || asText(item.summary), true)
        break
      case 'function_call': {
        const call = this.call(index)
        call.id = str(item.call_id) || call.id
        call.name = str(item.name) || call.name
        call.arguments = str(item.arguments) || call.arguments
        break
      }
    }
  }

  private responses(type: string, data: JsonObject) {
    if (type === 'response.output_text.annotation.added') this.web.response(data)
    const n = num(data.output_index)
    const slot = String(n)
    switch (type) {
      case 'response.output_text.delta':
      case 'response.refusal.delta':
        this.push('text', slot, str(data.delta))
        return
      case 'response.output_text.done':
      case 'response.refusal.done':
        this.push('text', slot, str(data.text) || str(data.refusal), true)
        return
      case 'response.reasoning_text.delta':
      case 'response.reasoning_summary_text.delta':
        this.push('reasoning', slot, str(data.delta))
        return
      case 'response.function_call_arguments.delta':
        this.call(n).arguments += str(data.delta)
        return
      case 'response.function_call_arguments.done':
        this.call(n).arguments = str(data.arguments) || this.call(n).arguments
        return
      case 'response.output_item.added':
      case 'response.output_item.done':
        this.outputItem(n, object(data.item))
        return
    }
    const response = object(data.response ?? data)
    this.metadata(response)
    if (
      type === 'response.completed' ||
      type === 'response.incomplete' ||
      type === 'response.done' ||
      Array.isArray(data.output)
    ) {
      for (const [index, item] of rows(response.output).entries()) this.outputItem(index, item)
      if (!this.text) this.push('text', '0', str(response.output_text), true)
      const status = str(response.status)
      const incomplete = type === 'response.incomplete' || status === 'incomplete'
      this.finish = incomplete
        ? str(object(response.incomplete_details).reason) || 'incomplete'
        : status || 'completed'
      this.ended = true
    }
  }

  private block(index: number, block: JsonObject) {
    this.items.set(index, { ...block })
    this.push('text', String(index), str(block.text), true)
    this.push('reasoning', String(index), str(block.thinking), true)
    if (block.type === 'tool_use') {
      const call = this.call(index)
      call.id = str(block.id)
      call.name = str(block.name)
      if (Object.keys(object(block.input)).length) call.arguments = JSON.stringify(block.input)
    }
  }

  private anthropic(type: string, data: JsonObject) {
    const n = num(data.index)
    const slot = String(n)
    if (Array.isArray(data.content)) {
      for (const [i, part] of rows(data.content).entries()) this.block(i, part)
      this.finish = str(data.stop_reason)
      this.ended = true
      return
    }
    if (type === 'message_start') this.metadata(object(data.message))
    if (type === 'content_block_start') this.block(n, object(data.content_block))
    if (type === 'content_block_delta') {
      const delta = object(data.delta)
      const item = this.items.get(n) ?? {}
      if (delta.type === 'text_delta') {
        item.text = str(item.text) + str(delta.text)
        this.push('text', slot, str(delta.text))
      }
      if (delta.type === 'thinking_delta') {
        item.thinking = str(item.thinking) + str(delta.thinking)
        this.push('reasoning', slot, str(delta.thinking))
      }
      if (delta.type === 'signature_delta') item.signature = str(item.signature) + str(delta.signature)
      if (delta.type === 'input_json_delta') this.call(n).arguments += str(delta.partial_json)
    }
    if (type === 'message_delta') this.finish = str(object(data.delta).stop_reason) || this.finish
    if (type === 'message_stop') this.ended = true
  }

  snapshot(): Turn {
    const calls = Array.from(this.pending)
      .sort(([i], [j]) => i - j)
      .map(([, call]) => ({ ...call }))
    const native = [...this.items]
      .sort(([i], [j]) => i - j)
      .map(([index, item]) => {
        const call = this.pending.get(index)
        if (item.type === 'tool_use' && call) {
          let input: unknown = {}
          try {
            input = JSON.parse(call.arguments || '{}')
          } catch {
            /* report invalid arguments as tool output */
          }
          return { ...item, input }
        }
        if (item.type === 'function_call' && call) return { ...item, arguments: call.arguments }
        return item
      })
    return {
      text: this.text,
      reasoning: this.reasoning,
      model: this.model,
      finish: this.finish,
      usage: readUsage(this.tokens, this.protocol),
      calls,
      native,
    }
  }

  complete(): Turn {
    const turn = this.snapshot()
    if (!this.ended)
      throw new EngineError(
        '响应在完成前中断，已保留部分内容。请先核对用量再决定是否重新发送。',
        'truncated',
      )
    if (!turn.text && !turn.calls.length && !turn.reasoning && !turn.finish) {
      throw new EngineError('模型没有返回可用的内容。', 'empty')
    }
    return turn
  }
}
