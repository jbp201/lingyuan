import { EngineError, errorText, redact } from './common'
import type { Round } from './contracts'

type Remedy = 'login' | 'model' | 'usage' | 'context'
type Help = { title: string; help: string; action?: Remedy }

export const failureGuide = {
  login: { title: '灵元登录已失效', help: '重新登录原账号后再发送。', action: 'login' },
  key: {
    title: '模型令牌不可用',
    help: '核对令牌的状态、分组与模型范围，或换一个可用方案。',
    action: 'model',
  },
  quota: { title: '可用额度不足', help: '核对余额和令牌限额，或选用其他可用方案。', action: 'model' },
  providerGroup: {
    title: '模型服务的分组授权已变化',
    help: '服务拒绝了当前密钥所属的专属分组。可切换其他已授权的分组或模型。若通过中转站使用，请让站点管理员核对上游渠道和分组。',
    action: 'model',
  },
  denied: { title: '当前方案无权调用', help: '请检查分组、模型和令牌的访问范围。', action: 'model' },
  model: {
    title: '模型或接口不可用',
    help: '换一个可用模型，或在管理方案中核对协议和服务地址。',
    action: 'model',
  },
  tools: { title: '此接口不接受工具调用', help: '要让灵元实际操作，请换支持工具的方案。', action: 'model' },
  tokenRate: { title: '站点限制读取令牌', help: '本次问题还没有发给模型。稍后可以再次发送。' },
  rate: { title: '请求过于频繁', help: '请稍后再发，或改用其他可用方案。', action: 'model' },
  upstream: { title: '模型服务暂时不可用', help: '请稍后再发，或换一个分组或模型。', action: 'model' },
  server: {
    title: '模型服务返回内部错误',
    help: '服务没有完成回复。请先核对已收到的内容、操作记录和用量。',
    action: 'usage',
  },
  timeout: {
    title: '等待服务响应超时',
    help: '请检查网络。再次发送前先核对已收到的内容和用量。',
    action: 'usage',
  },
  network: { title: '连接中断', help: '检查网络和服务地址。重发前请核对本次用量。', action: 'usage' },
  stream: {
    title: '没有收到完整回复',
    help: '已收到的部分会保留。请先核对本次用量和执行结果。',
    action: 'usage',
  },
  empty: { title: '没有收到有效内容', help: '查看本次用量或切换模型后再试。', action: 'model' },
  format: { title: '服务响应格式不符', help: '请在模型方案里核对接口地址和协议。', action: 'model' },
  context: { title: '本次输入过长', help: '可以减少附件，或整理前文后再发。', action: 'context' },
  images: { title: '图片大小超出限制', help: '请减少图片数量或缩小图片后再发。' },
  imageScope: {
    title: '这次没有发送项目图片',
    help: '原对话、项目或模型方案发生变化，请回到项目重新核对图片。',
  },
  size: { title: '响应超过读取上限', help: '尝试分段生成，已收到的内容仍然保留。' },
  request: { title: '服务未接受请求', help: '请核对输入内容、附件和这个模型支持的功能。', action: 'model' },
  call: { title: '模型返回了无效的工具调用', help: '该步骤未执行。继续前先核对已有成果。' },
  generation: { title: '已达到本轮输出上限', help: '已保留部分内容，可从中断处继续。' },
  repetition: {
    title: '相同查询没有新结果，已停止',
    help: '已有文件和操作记录已保留。核对后可补充具体路径或范围再继续。',
  },
  drawingLimit: {
    title: '已到绘图请求上限',
    help: '请先核对文件和可用草图。未完成时可调整要求再继续绘制。',
  },
  steps: { title: '已达到本次任务的步骤上限', help: '最后提出的操作未执行，请核对现有成果再继续。' },
} satisfies Record<string, Help>

export type FailureKind = keyof typeof failureGuide
export type RunFailure = {
  kind: FailureKind
  during: 'setup' | 'model'
  http?: number
  code?: string
  retryAt?: number
  request?: string
  detail?: string
}

function label(error: EngineError, sent: boolean): FailureKind | undefined {
  const { status, code } = error
  if (code === 'token_rate') return 'tokenRate'
  if (code === 'tool_support') return 'tools'
  if (code === 'context') return 'context'
  if (code === 'images') return 'images'
  if (code === 'image_scope') return 'imageScope'
  if (code === 'timeout') return 'timeout'
  if (code === 'network' || code === 'connection') return 'network'
  if (code === 'empty') return 'empty'
  if (code === 'bad_call') return 'call'
  if (code === 'invalid_stream' || code === 'truncated') return 'stream'
  if (code === 'size') return 'size'
  if (code === 'group') return 'denied'
  if (['session', 'identity', 'login'].includes(code) || (!sent && status === 401)) return 'login'
  if (code === 'api_key' || code === 'token' || status === 401) return 'key'
  if (['model', 'protocol', 'address', 'provider_id', 'identity_changed'].includes(code)) return 'model'
  if (code !== 'provider' && code !== 'provider_stream' && code !== 'format') return
  // Only consider service codes for this response. A model's ordinary text
  // or a tool result must never become an action, a login or a new request.
  if (
    sent &&
    status === 403 &&
    code === 'provider' &&
    /(?:所属|绑定的?)专属分组(?:已)?不再允许当前用户使用/u.test(error.message)
  )
    return 'providerGroup'
  const reason = error.serviceCode
  if (reason === 'server_error') return 'server'
  if (
    reason &&
    [
      'context_length_exceeded',
      'context_window_exceeded',
      'input_too_long',
      'model_context_window_exceeded',
    ].includes(reason)
  )
    return 'context'
  if (reason === 'invalid_api_key' || reason === 'authentication_error') return 'key'
  if (reason === 'permission_denied') return 'denied'
  if (
    reason === 'no_available_channel' ||
    reason === 'channel_not_found' ||
    reason === 'model_not_available' ||
    reason === 'service_unavailable' ||
    reason === 'overloaded_error'
  )
    return 'upstream'
  if (
    status === 402 ||
    (reason &&
      [
        'insufficient_user_quota',
        'token_quota_exhausted',
        'insufficient_quota',
        'insufficient_balance',
        'quota_exceeded',
        'billing_hard_limit_reached',
      ].includes(reason))
  )
    return 'quota'
  if (
    status === 429 ||
    (reason && ['rate_limit_exceeded', 'rate_limit_error', 'too_many_requests'].includes(reason))
  )
    return 'rate'
  if (status === 403) return 'denied'
  if (status === 404 || status === 405 || reason === 'model_not_found' || reason === 'invalid_model')
    return 'model'
  if (status === 413) return 'context'
  if (status === 408 || status === 504) return 'timeout'
  if (status && status >= 500) return 'upstream'
  if (code === 'format') return 'format'
  if (code === 'provider_stream') return 'stream'
  return 'request'
}

// Diagnostics are treated as text. Avoid echoing request bodies, URLs with
// query parameters, client credentials or an HTML block from a proxy.
function excerpt(error: EngineError, secrets: readonly string[]) {
  const value = errorText(error, secrets)
  if (
    /[\r\n<>\{\}\[\]]/.test(value) ||
    /authorization|cookie|passw(?:or)?d|secret|credential|api[-_ ]?key|access[-_ ]?token|token\s*[:=]|密码|密钥|签名|口令/i.test(
      value,
    )
  )
    return
  return value
    .replace(/https?:\/\/\S+/gi, '[地址]')
    .replace(/[a-zA-Z0-9+/_-]{28,}={0,2}/g, '[已隐藏]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}
export function explainFailure(
  error: unknown,
  rounds: Round[],
  secrets: readonly string[],
): RunFailure | undefined {
  if (!(error instanceof EngineError)) return
  const sent =
    rounds.length > 0 &&
    ![
      'context',
      'images',
      'token_rate',
      'model',
      'token',
      'login',
      'group',
      'identity',
      'identity_changed',
      'api_key',
    ].includes(error.code)
  const kind = label(error, sent)
  if (!kind) return
  const request = error.requestId || (sent ? rounds.at(-1)?.requestId : undefined)
  const http = error.status
  return {
    kind,
    during: sent ? 'model' : 'setup',
    http: http && http >= 400 && http <= 599 ? http : undefined,
    code: error.serviceCode || error.code,
    retryAt:
      error.retryAt && Number.isFinite(error.retryAt) && error.retryAt <= 8640000000000000
        ? error.retryAt
        : undefined,
    request: request && redact(request, secrets) === request ? request : undefined,
    detail:
      kind === 'tokenRate' || kind === 'providerGroup' || (kind === 'rate' && error.retryAt)
        ? undefined
        : excerpt(error, secrets),
  }
}

export function summaryOf(problem: RunFailure): string {
  const guide = failureGuide[problem.kind]
  return guide.title + '。' + guide.help
}
