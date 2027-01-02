import type { Route } from '../engine/contracts'
import { outputBudget } from '../engine/output-budget'

/** Per saved model. The input planner allocates characters; providers
 * account for generated tokens. They are intentionally different units. */
export type ModelLimits = { contextChars?: number; maxOutputTokens?: number }
const inputRange = [4096, 2000000] as const
const outputRange = (route?: Route) => [128, outputBudget(route).maximum] as const
const inside = (value: number | undefined, bounds: readonly [number, number]) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= bounds[0] && value <= bounds[1]
    ? value
    : undefined

function valueOf(text: string, range: readonly [number, number], name: string) {
  const normalized = text.normalize('NFKC').trim()
  if (!normalized) return
  if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(normalized)) {
    const value = inside(Number(normalized.replaceAll(',', '')), range)
    if (value !== undefined) return value
  }
  throw Error(
    name +
      '请填 ' +
      range[0].toLocaleString('zh-CN') +
      ' 到 ' +
      range[1].toLocaleString('zh-CN') +
      ' 的整数，或留空。',
  )
}

export function parseLimits(input: string, output: string, route?: Route): ModelLimits | undefined {
  const contextChars = valueOf(input, inputRange, '上下文预算')
  const maxOutputTokens = valueOf(output, outputRange(route), '输出上限')
  return contextChars || maxOutputTokens ? { contextChars, maxOutputTokens } : undefined
}

export function selectedLimits(limits?: ModelLimits, route?: Route): ModelLimits | undefined {
  const contextChars = inside(limits?.contextChars, inputRange)
  const maxOutputTokens = inside(limits?.maxOutputTokens, outputRange(route))
  return contextChars || maxOutputTokens ? { contextChars, maxOutputTokens } : undefined
}
export function requestLimits(
  limits: ModelLimits | undefined,
  fileLimit: number | undefined,
  route?: Route,
) {
  const result = selectedLimits(limits, route)
  const output = result?.maxOutputTokens
  // Keep a lower task-specific limit. A long file, for instance, may use
  // several requests; this figure applies to one generation, not their sum.
  return {
    contextChars: result?.contextChars,
    maxOutputTokens: output && fileLimit ? Math.min(output, fileLimit) : (output ?? fileLimit),
  }
}
