import { EngineError, redact } from './common'
import type { StreamField, Turn } from './turn'

// Providers can break one value into any number of deltas. Keep only a
// possible prefix of this connection's credential, not an entire line or
// answer. Do not delay ordinary text (especially short CJK messages).
export function visibleOutput(secret: string, emit: (type: StreamField, text: string) => void) {
  const held: Record<StreamField, string> = { text: '', reasoning: '' }
  const key = secret.length >= 6 ? secret : ''
  const push = (type: StreamField, part: string) => {
    if (!key) {
      emit(type, part)
      return
    }
    const next = held[type] + part
    const safe = next.replaceAll(key, '[已隐藏]')
    let pending = safe.indexOf(key[0], Math.max(0, safe.length - key.length + 1))
    while (pending >= 0 && !key.startsWith(safe.slice(pending))) pending = safe.indexOf(key[0], pending + 1)
    held[type] = pending >= 0 ? safe.slice(pending) : ''
    const ready = pending >= 0 ? safe.slice(0, pending) : safe
    if (ready) emit(type, ready)
  }
  return {
    push,
    finish(interrupted: boolean) {
      for (const type of ['text', 'reasoning'] as const) {
        const rest = held[type]
        held[type] = ''
        if (rest) emit(type, interrupted && rest.length >= 6 ? '[已隐藏]' : rest)
      }
    },
  }
}

// Tool receipts and the next native message have to agree. Do not rewrite
// an argument, invoke it with hidden text or forward a credential in the
// provider's unmodified exchange (which can include signed content).
export function checkExchange(turn: Turn, key: string) {
  if (key.length < 6 || !turn.calls.length) return
  const contains = (text: string) => text.includes(key)
  const privateValue = (value: unknown) => JSON.stringify(value).includes(JSON.stringify(key).slice(1, -1))
  const leaked =
    contains(turn.text) ||
    contains(turn.reasoning) ||
    privateValue(turn.native) ||
    turn.calls.some((call) => {
      if (contains(call.id) || contains(call.name) || contains(call.arguments)) return true
      if (!call.arguments.includes('\\')) return false
      try {
        return privateValue(JSON.parse(call.arguments))
      } catch {
        return false
      }
    })
  if (leaked) throw new EngineError('模型的工具请求含有当前连接凭据。已停止本轮操作。', 'private_output')
}

export function publicReceipt(value: string, secret: string, fallback: string) {
  return redact(value, [secret]) === value ? value : fallback
}
