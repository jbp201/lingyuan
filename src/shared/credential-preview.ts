/** High-confidence patterns only. This is a local editing aid, not a
 * substitute for checking the rest of the text, pictures or attachments. */
export type SensitivePart = { from: number; to: number; kind: '令牌' | '授权' | '凭据' | '账号' | '私钥' }
const token =
  /\b(?:sk-|nap_|gh[pousr]_|glpat-|github_pat_|xox[baprs]-)[\w-]{14,}|Bearer\s+(?<auth>[a-z0-9._~+/=-]{16,})|(?:\b(?:api[-_]?key|(?:access|api|auth|refresh)[-_]?token|new_api_refresh|token|password|passwd|secret|client[-_]?secret)\b|密码|密钥|口令|令牌)["']?[ \t]*[:：=][ \t]*["']?(?<value>[a-z0-9][a-z0-9+~!@#%^*\/_.=-]{11,})|https?:\/\/(?<credentials>[^:\s/@]{1,160}:[^\s/@]{1,360})@|-----BEGIN (?<pem>(?:[A-Z0-9]+ )*PRIVATE KEY)-----/giu

export function sensitiveParts(text: string) {
  const parts: SensitivePart[] = []
  // A new expression per scan keeps two simultaneous editors independent.
  const find = new RegExp(token.source, token.flags)
  let m: RegExpExecArray | null
  while ((m = find.exec(text))) {
    const { auth, value, credentials, pem } = m.groups ?? {}
    let from = m.index,
      to = find.lastIndex
    let kind: SensitivePart['kind'] = '令牌'
    if (pem) {
      const end = '-----END ' + pem + '-----'
      const pos = text.indexOf(end, to)
      to = find.lastIndex = pos < 0 ? text.length : pos + end.length
      kind = '私钥'
    } else if (credentials) {
      to--
      from = to - credentials.length
      kind = '账号'
    } else if (value || auth) {
      from = to - (auth || value).length
      kind = auth ? '授权' : '凭据'
    }
    parts.push({ from, to, kind })
  }
  return parts
}

const mark = (part: SensitivePart) => '[已隐藏' + part.kind + ']'
export function maskText(text: string, parts = sensitiveParts(text)) {
  if (!parts.length) return text
  const chunks: string[] = []
  let at = 0
  for (const part of parts) {
    chunks.push(text.slice(at, part.from), mark(part))
    at = part.to
  }
  chunks.push(text.slice(at))
  return chunks.join('')
}

export function maskedEdit(text: string, parts: SensitivePart[], caret: number) {
  let move = 0
  for (const part of parts) {
    if (caret <= part.from) break
    move += mark(part).length - (Math.min(caret, part.to) - part.from)
  }
  return { text: maskText(text, parts), caret: caret + move }
}

/** Also match credentials completed by joining the clipboard to a prefix
 * or suffix already in the editor. Do not alter independent existing text. */
export function reviewPaste(text: string, from: number, to: number, plain: string) {
  const value = plain.replace(/\r\n?/g, '\n')
  if (!value) return
  const next = text.slice(0, from) + value + text.slice(to)
  const caret = from + value.length
  const all = sensitiveParts(next)
  const hits = all.filter((p) => p.from < caret && p.to > from)
  if (!hits.length) return
  const start = hits[0].from
  // Always mask the other original values in this short on-screen preview.
  const safe = maskText(next, all)
  const position = maskedEdit(next, all, start).caret
  const begin = Math.max(0, position - 64)
  const sample =
    (begin ? '…' : '') + safe.slice(begin, position + 178) + (safe.length > position + 178 ? '…' : '')
  return {
    count: hits.length,
    sample,
    original: { text: next, caret },
    clean: maskedEdit(next, hits, caret),
  }
}
