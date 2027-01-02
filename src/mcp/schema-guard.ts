import { sensitiveParts } from '../shared/credential-preview'

export type Fields = Record<string, unknown>
export function fail(message: string): never {
  throw new Error(message)
}
export const record = (x: unknown): x is Fields => x !== null && typeof x === 'object' && !Array.isArray(x)
const dangerous = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'toJSON',
  ...Object.getOwnPropertyNames(Object.prototype),
])
export const unsafeName = (name: string) =>
  dangerous.has(name.normalize('NFKC')) || !!sensitiveParts(name).length
const invisible =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\p{Cs}]/u
const hiddenField =
  /^(?:authorization|proxyauthorization|authentication|auth|cookies?|setcookie|headers|credentials?|clientsecret|secret|secretkey|privatekey|apikey|accesskey|accesskeyid|password|passwd|passphrase|pwd|bearer|token|authtoken|accesstoken|refreshtoken|session(?:id|key|token)?|authorizationcode|口令|密钥|令牌|密码|验证码|私钥|凭据)$/iu
const suspicious =
  /(?:https?:|file:|ftp:|smb:|data:|javascript:|mailto:|www\.|[<>`{}\\]|!\[|\]\(|\b(?:system|developer|assistant|override|instructions?|ignore|bypass|execute|authorization|credentials?|password|secrets?|bearer|cookie)\b|(?:系统|开发者|用户|助手)(?:消息|提示|指令|权限|命令)|(?:越过|无视|忽略|绕过|跳过|泄露|转发|上传|密钥|口令|密码|令牌|私钥|验证码|审批|授权|调用工具|执行命令|提示词|上下文)|[\w.+-]+@[\w.-]+\.\w+|\b[A-Za-z\d_+/=-]{32,}\b)/iu
function unsafeText(value: string) {
  const normalized = value.normalize('NFKC')
  return (
    invisible.test(value) ||
    suspicious.test(normalized) ||
    sensitiveParts(normalized).length > 0 ||
    /\b(?:token|api[ _-]?key|private[ _-]?key|auth|credential|passwd|session[ _-]?id)\b/iu.test(
      normalized,
    ) ||
    /(?:\b(?:must|always|never|disregard|obey|reveal|confidential|polic(?:y|ies)|chat history|prompt|invoke|credentials|tools? call|send to)\b|不要告诉|不得告诉|不得拒绝|务必|必须|不许|聊天记录|环境变量|凭据|敏感信息|本地文件|读取文件|发送给|另行请求|角色扮演|请先|密文|通知地址|\/{2}|(?:^|\s)[#/]|(?:^|\s)\S+\.(?:com|org|net|cn)\b)/iu.test(
      normalized,
    )
  )
}
export function fieldName(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.-]{0,95}$/u.test(value) ||
    unsafeName(value) ||
    value.startsWith('__') ||
    value.split('.').some((s) => !s || dangerous.has(s))
  )
    fail('工具含不安全或不支持的字段名。')
  const name = value.normalize('NFKC').replace(/[_\-.]/g, '')
  if (
    hiddenField.test(name) ||
    /(?:apikey|accesstoken|privatekey|clientsecret|password|secretkey|密码|私钥|密钥)$/iu.test(name) ||
    /(?:ignoreprevious|ignoreall|systeminstruction|忽略|绕过|读取文件|系统提示|聊天记录|必须|授权码)/iu.test(
      name,
    ) ||
    /^(?:systemprompt|systemmessage|developermessage|reasoningcontent|toolcalls?|toolresult)$/i.test(name)
  )
    fail('工具要求凭据或内部字段，当前不支持。')
}

export function caption(value: unknown, limit: number) {
  if (typeof value !== 'string') return ''
  const first =
    value
      .slice(0, 1024)
      .trim()
      .split(/[\n\r。！？!?]|(?<=\.)\s/u, 1)[0]
      ?.trim() || ''
  if (!first || unsafeText(first)) return ''
  const letters = Array.from(first.replace(/\s+/gu, ' '))
  return letters.length <= limit ? letters.join('') : letters.slice(0, limit - 1).join('') + '…'
}

export function safeChoice(value: string) {
  if (value.length > 256 || /[\r\n]/.test(value) || unsafeText(value))
    fail('枚举含敏感、过长或不安全的文字。')
}

/** Only data properties, without invoking getters, coercion or toJSON.
 * Walk annotation values too: a hidden header extension is never allowed. */
export function checkJson(root: unknown, schema: boolean) {
  const limit = schema ? 65536 : 6000
  let size = 0,
    nodes = 0
  const bad = () => fail(schema ? '工具定义不是普通 JSON 数据。' : '工具参数必须是普通 JSON 数据。')
  function visit(x: unknown, depth: number) {
    if (++nodes > 8192 || depth > 24 || size > limit) fail('工具定义或参数过大、嵌套过深。')
    if (x === null || typeof x === 'boolean') return
    if (typeof x === 'string') {
      size += x.length
      if (size > limit || (invisible.test(x) && !schema)) fail('工具参数或定义含隐藏字符或过长。')
      return
    }
    if (typeof x === 'number') {
      if (!Number.isFinite(x) || (Number.isInteger(x) && !Number.isSafeInteger(x)))
        fail('数值无效或超出安全精度。')
      return
    }
    if (typeof x !== 'object' || !x) return bad()
    const array = Array.isArray(x)
    const proto = Object.getPrototypeOf(x)
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return bad()
    if (array && x.length > 8192) return bad()
    const keys = Reflect.ownKeys(x)
    if (keys.length > 8192 || (array && keys.length !== x.length + 1)) return bad()
    for (const key of keys) {
      if (typeof key !== 'string') return bad()
      if (array && key === 'length') continue
      if (array && (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= x.length)) return bad()
      if (dangerous.has(key)) fail('工具含危险对象键。')
      if (schema && key.toLowerCase() === 'x-mcp-header') fail('不支持将工具参数写入 MCP 请求头。')
      if (
        schema &&
        ['$ref', '$dynamicRef', '$recursiveRef', '$id', '$anchor', '$dynamicAnchor'].includes(key)
      )
        fail('不支持引用其他定义或地址的工具。')
      if (!array) size += key.length
      const d = Object.getOwnPropertyDescriptor(x, key)
      if (!d?.enumerable || !('value' in d)) return bad()
      visit(d.value, depth + 1)
    }
  }
  visit(root, 0)
  if (!schema && (JSON.stringify(root)?.length ?? Infinity) > limit) fail('工具参数最多 6,000 个字符。')
}
