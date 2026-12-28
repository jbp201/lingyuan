import type { Account, LogRow, Page, Token, TrendPoint } from './contracts'
import { EngineError, num, object, redact, rows, str, strings, type JsonObject } from './common'

export function account(data: unknown): Account {
  const value = object(data)
  const id = num(value.id)
  if (!Number.isSafeInteger(id) || id < 1) throw new EngineError('无法确认账号身份。', 'identity')
  return {
    id,
    username: str(value.username),
    displayName: str(value.display_name) || str(value.username),
    group: str(value.group),
    quota: num(value.quota),
    used: num(value.used_quota),
    requests: num(value.request_count),
  }
}

export function listPage<T>(
  data: unknown,
  page: number,
  size: number,
  map: (value: JsonObject) => T,
): Page<T> {
  const value = object(data)
  const items = Array.isArray(data) ? data : value.items
  if (!Array.isArray(items)) throw new EngineError('服务返回的分页数据不完整。', 'format')
  const mapped = rows(items).map(map)
  return {
    rows: mapped,
    page: num(value.page ?? value.p, page) || page,
    pageSize: num(value.page_size, size) || size,
    total: num(value.total, mapped.length),
  }
}

export function token(row: JsonObject, group: string): Token {
  const limits = Array.isArray(row.model_limits)
    ? strings(row.model_limits)
    : str(row.model_limits).split(',')
  const key = str(row.key)
  return {
    id: num(row.id),
    name: str(row.name),
    group: str(row.group) || group,
    suffix: key.length > 4 ? key.slice(-4) : '',
    status: num(row.status),
    expires: num(row.expired_time, -1),
    remaining: row.unlimited_quota === true ? null : num(row.remain_quota),
    used: num(row.used_quota),
    models: row.model_limits_enabled ? limits.map((name) => name.trim()).filter(Boolean) : null,
    autoGroups: strings(row.auto_groups),
  }
}

function details(input: unknown): JsonObject {
  if (typeof input !== 'string') return object(input)
  try {
    return object(JSON.parse(input))
  } catch {
    return {}
  }
}

export function logRow(row: JsonObject): LogRow {
  const other = details(row.other)
  const hasQuota =
    typeof row.quota === 'number' || (typeof row.quota === 'string' && row.quota.trim() !== '')
  const actual = str(other.upstream_model_name) || str(other.actual_model_name) || str(other.response_model)
  return {
    id: num(row.id),
    at: num(row.created_at),
    type: num(row.type),
    token: str(row.token_name),
    group: str(row.group),
    model: str(row.model_name),
    actualModel: actual || undefined,
    requestId: str(row.request_id),
    quotaReported: hasQuota && Number.isFinite(Number(row.quota)),
    input: num(row.prompt_tokens),
    output: num(row.completion_tokens),
    cached: num(other.cache_tokens ?? other.cache_read_input_tokens),
    quota: num(row.quota),
    seconds: num(row.use_time),
    stream: row.is_stream === true,
    detail: redact(str(row.content)).slice(0, 1600),
  }
}
export function trendPoint(row: JsonObject): TrendPoint {
  return {
    at: num(row.created_at),
    model: str(row.model_name),
    requests: num(row.count),
    tokens: num(row.token_used ?? row.tokens),
    quota: num(row.quota),
  }
}
