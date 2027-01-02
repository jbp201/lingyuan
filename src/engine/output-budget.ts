import type { Route, RunRequest } from './contracts'

// DeepSeek counts reasoning and the serialized tool call against the same
// completion ceiling. Reserve room for a whole deliverable on every tool turn.
// https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/
export const deepSeekOutput = {
  reply: 65_536,
  execute: 131_072,
  maximum: 393_216,
} as const
const standard = { reply: 8192, execute: 8192, maximum: 128_000 }

export function outputBudget(route?: Route) {
  if (!route || !/^deepseek-(?:flash|v4-pro)$/i.test(route.model)) return standard
  if (route.kind === 'deepseek') return deepSeekOutput
  // A manually configured official endpoint is equivalent. A relay with
  // the same model name can have an entirely different output limit.
  if (
    route.kind === 'custom' &&
    /^https:\/\/api\.deepseek\.com(?::443)?(?:\/(?:anthropic\/)?v1)?\/?$/i.test(route.baseUrl)
  )
    return deepSeekOutput
  return standard
}

export function automaticOutput(request: Pick<RunRequest, 'route' | 'mode' | 'thinking'>) {
  const budget = outputBudget(request.route)
  return request.mode === 'execute' || request.thinking === 'max' ? budget.execute : budget.reply
}

// SSE repeats JSON metadata around each fragment. Account for the framing
// separately from the completion, without buffering whole streams.
export const deepSeekStreamSize = deepSeekOutput.maximum * 512
