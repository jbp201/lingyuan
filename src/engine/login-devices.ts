import type { LoginDevice } from './contracts'
import { EngineError, identifier, num, object, str } from './common'

function seconds(value: unknown) {
  const timestamp = num(value)
  if (timestamp > 0) return Math.floor(timestamp > 1e11 ? timestamp / 1000 : timestamp)
  const date = Date.parse(str(value))
  return Number.isFinite(date) ? Math.floor(date / 1000) : 0
}
const shortAddress = (value: string) => {
  const raw = value.trim().replace(/^::ffff:/i, '')
  const v4 = raw.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/)
  if (v4) return v4[1] + '.' + v4[2] + '.*.*'
  const v6 = raw.match(/^([a-f0-9]{1,4}):([a-f0-9]{1,4}):[a-f0-9:]+$/i)
  return v6 ? v6[1] + ':' + v6[2] + ':…' : ''
}

function clientName(raw: string) {
  const os = /Android/i.test(raw)
    ? 'Android'
    : /Windows/i.test(raw)
      ? 'Windows'
      : /iPhone|iPad/i.test(raw)
        ? 'iOS'
        : /Macintosh|Mac OS X/i.test(raw)
          ? 'macOS'
          : /Linux/i.test(raw)
            ? 'Linux'
            : ''
  const browser = /Lingyuan/i.test(raw)
    ? '灵元'
    : /Edg(?:A|iOS)?\//i.test(raw)
      ? 'Edge'
      : /Firefox\/|FxiOS\//i.test(raw)
        ? 'Firefox'
        : /Chrome\/|CriOS\//i.test(raw)
          ? 'Chrome'
          : /Safari\//i.test(raw)
            ? 'Safari'
            : ''
  return [os, browser].filter(Boolean).join(' · ') || '其他客户端'
}
function methodLabel(kind: string) {
  switch (kind.toLowerCase()) {
    case 'password':
    case 'local':
      return '密码登录'
    case 'passkey':
      return '通行密钥'
    case 'oauth':
    case 'oidc':
      return '第三方登录'
    case '2fa':
    case 'totp':
      return '二次验证'
    default:
      return '账号登录'
  }
}

/** The UI receives an opaque reference that is only valid for this snapshot
 * of this account. Session IDs and full IP / agent strings stay in the engine. */
export class LoginDirectory {
  private refs = new Map<string, string>()
  list(raw: unknown, current?: string): LoginDevice[] {
    this.refs.clear()
    const page = object(raw)
    const values = Array.isArray(raw) ? raw : (page.sessions ?? page.items ?? page.list)
    if (!Array.isArray(values)) throw new EngineError('未能读取登录设备列表。请刷新后再试。', 'format')
    const records = values.map(object)
    const ours = new Set(records.filter((v) => v.current === true).map((v) => str(v.sid)))
    if (current) ours.add(current)
    const seen = new Set<string>()
    const results: LoginDevice[] = []
    for (const item of records) {
      const sid = str(item.sid)
      if (!/^[a-zA-Z0-9_-]{8,160}$/.test(sid) || seen.has(sid)) continue
      seen.add(sid)
      const here = ours.has(sid),
        handle = identifier()
      if (!here) this.refs.set(handle, sid)
      results.push({
        handle,
        current: here,
        device: clientName(str(item.user_agent)),
        network: shortAddress(str(item.ip)),
        method: methodLabel(str(item.login_method)),
        created: seconds(item.created_at),
        active: seconds(item.last_active_at),
        expires: seconds(item.expires_at),
      })
    }
    if (records.length && !results.length) throw new EngineError('站点返回了无法区分的登录记录。', 'format')
    return results.sort(
      (a, b) => Number(b.current) - Number(a.current) || b.active - a.active || b.created - a.created,
    )
  }
  take(handle: string, current?: string) {
    const sid = this.refs.get(handle)
    this.refs.delete(handle)
    if (!sid || sid === current) throw new EngineError('这条登录记录已改变，请刷新后重新选择。', 'stale')
    return sid
  }
}
