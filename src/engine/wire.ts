import type { Message, Protocol, Route, RunRequest, Tool } from './contracts'
import type { Prompt, Exchange } from './context'
import type { Turn } from './turn'
import { withPictures, type ReviewedPicture } from './reviewed-picture'
import { recordExchange, withSupplement } from './continuity'
import { bounded, EngineError, type JsonObject } from './common'
import { hostedTools } from './web-sources'
import { automaticOutput, outputBudget } from './output-budget'
import { effectiveThinking, deepRoute as deepSeek, modernClaude as usesAdaptiveThinking } from './effort'

export function declareTools(tools: readonly Tool[], protocol: Protocol): JsonObject[] {
  return tools.map(({ name, description, parameters }) => {
    if (protocol === 'anthropic') return { name, description, input_schema: parameters }
    if (protocol === 'responses') return { type: 'function', name, description, parameters, strict: false }
    return { type: 'function', function: { name, description, parameters } }
  })
}

function inference(request: RunRequest, maximum: number): JsonObject {
  const { route, temperature } = request
  const thinking = effectiveThinking(route, request.thinking)
  const config: JsonObject = {}
  const deep = deepSeek(route)
  const modernClaude = usesAdaptiveThinking(route)
  if (
    typeof temperature === 'number' &&
    Number.isFinite(temperature) &&
    !deep &&
    !modernClaude &&
    (!thinking || thinking === 'off' || thinking === 'auto')
  ) {
    config.temperature = Math.min(route.protocol === 'anthropic' ? 1 : 2, Math.max(0, temperature))
  }
  if (!thinking || thinking === 'auto') return config
  const effort = thinking === 'off' ? 'none' : thinking
  if (route.protocol === 'responses') {
    config.reasoning = { effort, ...(!deep && thinking !== 'off' && { summary: 'auto' }) }
  } else if (route.protocol === 'chat') {
    if (deep) {
      config.thinking = { type: thinking === 'off' ? 'disabled' : 'enabled' }
      if (thinking !== 'off') config.reasoning_effort = effort
    } else config.reasoning_effort = effort
  } else if (thinking === 'off') {
    config.thinking = { type: 'disabled' }
  } else if (deep || modernClaude) {
    config.thinking = { type: deep ? 'enabled' : 'adaptive' }
    config.output_config = { effort }
  } else {
    if (maximum <= 1024) throw new EngineError('启用思考时需将输出上限设为 1024 以上。', 'thinking_budget')
    const amount = { low: 1024, medium: 2048, high: 4096, xhigh: 6144, max: 8192 }[thinking]
    config.thinking = { type: 'enabled', budget_tokens: Math.min(maximum - 1, amount) }
  }
  return config
}

function imageBlock(url: string, protocol: Protocol): JsonObject {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([a-z0-9+/]+={0,2})$/i.exec(url)
  if (!match) throw new EngineError('请选择 PNG、JPEG、WebP 或 GIF 本地图片。', 'image')
  if (protocol === 'chat') return { type: 'image_url', image_url: { url } }
  if (protocol === 'responses') return { type: 'input_image', image_url: url }
  return { type: 'image', source: { type: 'base64', media_type: match[1].toLowerCase(), data: match[2] } }
}

function message(m: Message, route: Route, tools: boolean): JsonObject {
  const { protocol } = route
  const content =
    m.role === 'user' && m.images?.length
      ? [
          ...(m.content
            ? [{ type: protocol === 'responses' ? 'input_text' : 'text', text: m.content }]
            : []),
          ...m.images.map((url) => imageBlock(url, protocol)),
        ]
      : m.content
  const result: JsonObject = { role: m.role, content }
  if (m.role === 'assistant' && protocol === 'chat' && tools && deepSeek(route) && m.reasoning) {
    result.reasoning_content = m.reasoning
  }
  return result
}

export function payload(
  request: RunRequest,
  prompt: Prompt,
  definitions: JsonObject[],
  pictures: ReviewedPicture[] = [],
): JsonObject {
  const { route } = request
  if (request.web && request.web !== 'off') {
    if (request.mode !== 'chat' || definitions.length)
      throw new EngineError('请在对话模式使用联网查询。', 'web_mode')
    definitions = hostedTools(route, request.web)
    if (!definitions.length) throw new EngineError('所选模型暂不支持这类联网请求。', 'web_protocol')
  }
  const output = bounded(request.maxOutputTokens, automaticOutput(request), 1, outputBudget(route).maximum)
  const stream = request.stream !== false
  if (pictures.length) {
    const total =
      prompt.messages.reduce((sum, m) => sum + (m.images || []).reduce((n, s) => n + s.length, 0), 0) +
      pictures.reduce((n, p) => n + p.image.length, 0)
    if (total > 24 * 1024 * 1024)
      throw new EngineError('图片总量过大，请减少图片或缩小所选范围。', 'images')
  }
  const messages = [
    ...prompt.messages.map((m) => message(m, route, !!definitions.length)),
    ...withPictures(route, prompt.blocks, pictures),
  ]
  const base = {
    model: route.model,
    stream,
    ...inference(request, output),
    ...(definitions.length ? { tools: definitions } : {}),
  }
  if (route.protocol === 'responses') {
    return {
      ...base,
      ...(request.web === 'search' ? { include: ['web_search_call.action.sources'] } : {}),
      input: messages,
      instructions: prompt.system,
      max_output_tokens: output,
      store: false,
    }
  }
  if (route.protocol === 'anthropic')
    return { ...base, messages, system: prompt.system, max_tokens: output }
  const field = /^(?:o[134]|gpt-[5-9])(?:\b|[.-])/i.test(route.model)
    ? 'max_completion_tokens'
    : 'max_tokens'
  return {
    ...base,
    messages: [{ role: 'system', content: prompt.system }, ...messages],
    [field]: output,
    ...(stream && { stream_options: { include_usage: true } }),
  }
}

export interface Feedback {
  id: string
  text: string
  ok: boolean
  summary: string
}

function chatExchange(turn: Turn, replies: Feedback[], route: Route): JsonObject[] {
  return [
    {
      role: 'assistant',
      content: turn.text || null,
      ...(turn.reasoning && deepSeek(route) ? { reasoning_content: turn.reasoning } : {}),
      tool_calls: turn.calls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments || '{}' },
      })),
    },
    ...replies.map((reply) => ({ role: 'tool', tool_call_id: reply.id, content: reply.text })),
  ]
}

function responseExchange(turn: Turn, replies: Feedback[]): JsonObject[] {
  const input = turn.native.filter((item) =>
    ['reasoning', 'message', 'function_call'].includes(String(item.type)),
  )
  const included = new Set(
    input.filter((item) => item.type === 'function_call').map((item) => item.call_id),
  )
  for (const call of turn.calls)
    if (!included.has(call.id))
      input.push({
        type: 'function_call',
        name: call.name,
        arguments: call.arguments || '{}',
        call_id: call.id,
      })
  return [
    ...input,
    ...replies.map((reply) => ({ type: 'function_call_output', call_id: reply.id, output: reply.text })),
  ]
}

function anthropicExchange(turn: Turn, replies: Feedback[]): JsonObject[] {
  return [
    { role: 'assistant', content: turn.native },
    {
      role: 'user',
      content: replies.map((reply) => ({
        type: 'tool_result',
        tool_use_id: reply.id,
        content: reply.text,
        is_error: !reply.ok,
      })),
    },
  ]
}

export function exchange(route: Route, turn: Turn, replies: Feedback[]): Exchange {
  const blocks =
    route.protocol === 'chat'
      ? chatExchange(turn, replies, route)
      : route.protocol === 'responses'
        ? responseExchange(turn, replies)
        : anthropicExchange(turn, replies)
  return recordExchange(
    {
      blocks,
      chars: JSON.stringify(blocks).length,
      summary: replies.map((item) => item.summary).join(' · '),
    },
    route.protocol,
    turn,
    replies,
  )
}

/** Append after every tool result. If a later request has to omit this
 * exchange, the accepted text will still be carried once in user context. */
export const addSupplement = withSupplement
