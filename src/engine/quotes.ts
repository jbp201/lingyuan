import type { Group, Model, Protocol, StationSnapshot, Token } from './contracts'
import { availableModels, estimateQuota, formatQuota, rateFor, tokenIssue } from './catalog'

export type QuoteInput = {
  input: number
  output: number
  cached: number
  cacheWrite: number
  requests: number
}
export type Quote = {
  key: string
  model: Model
  group: Group
  available: Token[]
  quota: number | null
  unit: string
  display: string
  metered: boolean
  belowUnit: boolean
}

export function quoteError(amounts: QuoteInput) {
  const { input, output, cached, cacheWrite, requests } = amounts
  if (
    ![input, output, cached, cacheWrite].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000000)
  )
    return '单次 token 数需为 0 到 1 亿的整数。'
  if (!Number.isInteger(requests) || requests < 1 || requests > 100000)
    return '调用次数需为 1 到 10 万的整数。'
  if (!input && !output) return '请输入预计的输入或输出 token 数。'
  if (cached + cacheWrite > input) return '缓存读取与写入的合计不能超过输入数。'
  return ''
}
function applies(m: Model, g: Group) {
  return m.groups.includes(g.name) || m.groups.includes('all') || g.name === 'auto'
}
export function estimates(s: StationSnapshot, a: QuoteInput, protocol?: Protocol) {
  if (quoteError(a)) return []
  const eligibility = new Map<string, Map<string, Token[]>>()
  for (const token of s.tokens) {
    if (tokenIssue(token)) continue
    const allowed = eligibility.get(token.group) ?? new Map<string, Token[]>()
    eligibility.set(token.group, allowed)
    for (const m of availableModels(s, token, protocol)) {
      if (!allowed.has(m.name)) allowed.set(m.name, [])
      allowed.get(m.name)!.push(token)
    }
  }
  const result: Quote[] = []
  for (const group of s.groups) {
    for (const model of s.models) {
      if (
        !model.protocols.length ||
        (protocol && !model.protocols.includes(protocol)) ||
        !applies(model, group)
      )
        continue
      const available = eligibility.get(group.name)?.get(model.name) || []
      const single = estimateQuota(s, model, group, a)
      const rate = rateFor(model, group, a.input)
      const raw =
        rate.perRequest ??
        ((a.input - a.cached - a.cacheWrite) * (rate.input || 0) +
          a.output * (rate.output || 0) +
          a.cached * (rate.cached || 0) +
          a.cacheWrite * (rate.cacheWrite || 0)) /
          1e6
      const belowUnit = single === 0 && raw > 0
      const quota =
        single !== null && Number.isSafeInteger(single * a.requests) ? single * a.requests : null
      const price = (v: number | null) =>
        v === null ? '站点结算' : belowUnit ? '< ' + formatQuota(s, a.requests) : formatQuota(s, v)
      result.push({
        key: group.name + '\0' + model.name,
        model,
        group,
        available,
        quota,
        unit: single === null ? '待结算' : belowUnit ? '< ' + formatQuota(s, 1) : formatQuota(s, single),
        display: price(quota),
        metered: rate.perRequest === null,
        belowUnit,
      })
    }
  }
  return result
}
