import type { Group, Model, Protocol, Rate, StationSnapshot, Token } from './contracts'
import { finite, num, object, rows, str, strings, type JsonObject } from './common'

type Catalog = Pick<
  StationSnapshot,
  'groups' | 'models' | 'quotaPerUnit' | 'currency' | 'exchangeRate' | 'maxLogDays' | 'logExportEnabled'
>

function unknownRate(): Rate {
  return { input: null, output: null, cached: null, cacheWrite: null, perRequest: null }
}
function factor(price: number | null, ratio: number | null): number | null {
  return price === null || ratio === null || ratio < 0 || price < 0 ? null : price * ratio
}

function standardPrice(row: JsonObject, unit: number): Rate {
  if (num(row.quota_type) === 1) return { ...unknownRate(), perRequest: finite(row.model_price) }
  const input = factor(finite(row.model_ratio), 1_000_000 / unit)
  return {
    input,
    output: factor(input, finite(row.completion_ratio)),
    cached: factor(input, finite(row.cache_ratio)),
    cacheWrite: factor(input, finite(row.create_cache_ratio)),
    perRequest: null,
  }
}

// Only affine token tiers have a deterministic text quote. No expression is evaluated as code.
function tier(source: string): Rate | null {
  const match = /^tier\s*\(\s*"(?:[^"\\]|\\.)*"\s*,\s*([^()]+)\s*\)$/u.exec(source.trim())
  if (!match) return null
  const rates: Record<string, number> = {}
  for (const term of match[1].split('+')) {
    const tokens = term.trim().split(/\s*\*\s*/u)
    if (tokens.length !== 2) return null
    const [name, amount] = /^[0-9]/.test(tokens[0]) ? [tokens[1], tokens[0]] : tokens
    if (!/^(?:p|c|cr|cc|cc1h|cc12h|ai|ao|img)$/.test(name) || Object.hasOwn(rates, name)) return null
    if (!/^\d+(?:\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount))) return null
    rates[name] = Number(amount)
  }
  if (rates.p === undefined || rates.c === undefined) return null
  return {
    input: rates.p,
    output: rates.c,
    cached: rates.cr ?? null,
    cacheWrite: rates.cc ?? null,
    perRequest: null,
  }
}

function prices(row: JsonObject, unit: number): Pick<Model, keyof Rate | 'tiers' | 'dynamic'> {
  const source = str(row.billing_expr).trim()
  if (!source && row.billing_mode !== 'tiered_expr') {
    return { ...standardPrice(row, unit), tiers: [], dynamic: false }
  }
  const unsupported = { ...unknownRate(), tiers: [], dynamic: true }
  let expression = source
  const levels: (Rate & { above: number })[] = []
  let above = 0
  while (expression.length && levels.length < 16) {
    const branch = /^len\s*(<=|<)\s*(\d+)\s*\?\s*(tier\s*\([^?():]*\))\s*:\s*/u.exec(expression)
    const current = tier(branch?.[3] ?? expression)
    if (!current) return unsupported
    levels.push({ above, ...current })
    if (!branch) break
    const cutoff = Number(branch[2]) - (branch[1] === '<' ? 1 : 0)
    if (!Number.isSafeInteger(cutoff) || cutoff <= above) return unsupported
    above = cutoff
    expression = expression.slice(branch[0].length).trim()
    if (!expression || levels.length === 16) return unsupported
  }
  if (!levels.length) return unsupported
  const { input, output, cached, cacheWrite, perRequest } = levels[0]
  return { input, output, cached, cacheWrite, perRequest, tiers: levels.slice(1), dynamic: false }
}

const protocols: Record<string, Protocol> = {
  openai: 'chat',
  'openai-response': 'responses',
  anthropic: 'anthropic',
}

export function catalog(status: JsonObject, price: JsonObject, accountGroups?: JsonObject): Catalog {
  const quotaPerUnit = num(status.quota_per_unit) > 0 ? num(status.quota_per_unit) : 500_000
  const display = str(status.quota_display_type)
  const currency =
    display === 'CUSTOM'
      ? str(status.custom_currency_symbol) || 'USD'
      : display === 'CNY'
        ? 'CNY'
        : display === 'TOKENS'
          ? 'TOKENS'
          : 'USD'
  const exchangeRate =
    display === 'CUSTOM'
      ? num(status.custom_currency_exchange_rate) || 1
      : display === 'CNY'
        ? num(status.usd_exchange_rate) || 1
        : 1
  const publicGroups = object(price.usable_group)
  const ratios = object(price.group_ratio)
  const groups = Object.keys(accountGroups ?? publicGroups).map((name): Group => {
    const details = object(accountGroups?.[name])
    return {
      name,
      description: str(details.desc) || str(publicGroups[name]),
      ratio: finite(details.ratio) ?? finite(ratios[name]),
    }
  })
  const vendors = new Map(rows(price.vendors).map((v) => [num(v.id), str(v.name)]))
  const models = rows(price.data).flatMap((row): Model[] => {
    const name = str(row.model_name)
    if (!name) return []
    const endpoints = strings(row.supported_endpoint_types)
    const supported = Array.from(
      new Set(endpoints.flatMap((id) => (Object.hasOwn(protocols, id) ? [protocols[id]] : []))),
    )
    return [
      {
        name,
        vendor: vendors.get(num(row.vendor_id)) || str(row.owner_by),
        groups: strings(row.enable_groups),
        protocols: endpoints.length ? supported : ['chat'],
        endpoints,
        ...prices(row, quotaPerUnit),
      },
    ]
  })
  return {
    models,
    groups,
    quotaPerUnit,
    currency,
    exchangeRate,
    maxLogDays: num(status.log_max_range_days) || 30,
    logExportEnabled:
      typeof status.log_export_enabled === 'boolean' ? status.log_export_enabled : undefined,
  }
}

export function tokenIssue(token: Token, nowSeconds = Date.now() / 1000): string | null {
  if (token.status === 2) return '令牌已停用'
  if (token.status === 3 || (token.expires > 0 && token.expires <= nowSeconds)) return '令牌已过期'
  if (token.status === 4 || (token.remaining !== null && token.remaining <= 0)) return '令牌额度已用完'
  if (token.status !== 1) return '令牌不可用'
  return null
}

export function availableModels(snapshot: StationSnapshot, token: Token, protocol?: Protocol): Model[] {
  if (tokenIssue(token)) return []
  const groups =
    token.group === 'auto'
      ? token.autoGroups.length
        ? token.autoGroups
        : snapshot.groups.map((g) => g.name)
      : [token.group]
  return snapshot.models.filter(
    (model) =>
      (!protocol || model.protocols.includes(protocol)) &&
      (!token.models || token.models.includes(model.name)) &&
      (model.groups.includes('all') ||
        model.groups.includes(token.group) ||
        groups.some((group) => model.groups.includes(group))),
  )
}

export function rateFor(model: Model, group: Group, inputTokens = 0): Rate {
  const tier = model.tiers.findLast((level) => inputTokens > level.above) ?? model
  const ratio = group.ratio
  if (model.dynamic || group.name === 'auto' || ratio === null) return unknownRate()
  return {
    input: factor(tier.input, ratio),
    output: factor(tier.output, ratio),
    cached: factor(tier.cached, ratio),
    cacheWrite: factor(tier.cacheWrite, ratio),
    perRequest: factor(tier.perRequest, ratio),
  }
}

export function estimateQuota(
  snapshot: StationSnapshot,
  model: Model,
  group: Group,
  usage: { input: number; output: number; cached?: number; cacheWrite?: number },
): number | null {
  const { input, output, cached = 0, cacheWrite = 0 } = usage
  if (
    ![input, output, cached, cacheWrite].every((v) => Number.isFinite(v) && v >= 0) ||
    input < cached + cacheWrite
  )
    return null
  const prices = rateFor(model, group, input)
  if (prices.perRequest !== null) return Math.round(snapshot.quotaPerUnit * prices.perRequest)
  if (
    prices.input === null ||
    prices.output === null ||
    (cached && prices.cached === null) ||
    (cacheWrite && prices.cacheWrite === null)
  )
    return null
  const amount =
    (input - cached - cacheWrite) * prices.input +
    output * prices.output +
    cached * (prices.cached ?? 0) +
    cacheWrite * (prices.cacheWrite ?? 0)
  return Math.round((amount * snapshot.quotaPerUnit) / 1_000_000)
}

export function formatQuota(snapshot: StationSnapshot, quota: number): string {
  if (snapshot.currency === 'TOKENS') return Math.round(quota).toLocaleString('zh-CN')
  const amount = (quota * snapshot.exchangeRate) / snapshot.quotaPerUnit
  const prefix = snapshot.currency === 'USD' ? '$' : snapshot.currency === 'CNY' ? '¥' : snapshot.currency
  return prefix + amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
}
