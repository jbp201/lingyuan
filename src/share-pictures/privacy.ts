import { redact } from '../engine/common'
import { redactShare } from '../sync/wire'
import { parts, separator, visibleText } from './cells'
import {
  mask,
  noImage,
  noUrl,
  maxCharacters,
  maxItems,
  maxWords,
  type Content,
  type Excerpt,
  type LinkStyle,
  type Style,
} from './model'

const web =
  /(?:https?:\/\/|www\.|(?<![\w.@/-])(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?=[/?#]))(?:[^\s<>"'`“”‘’\]?#|《》【】、，。？！；（）]|\](?!\())*(?:[?#](?:[^\s<>\]|《》【】、，。？！；（）]|\](?!\())*)?/gi
const image = /!\[[^\]\[\n]*\]\((?:[^\n()]|\([^\n()]*\))*\)|!\[[^\]\[\n]*\]\[[^\]\[\n]*\]|<img\b[^>]*>/gi
const destination = /\[([^\]\[\n]+)\]\(\s*<?((?:[^\n()<>\s]|\([^\n()]*\))*)>?(?:\s+["'][^)\n]*["'])?\s*\)/g
const nonWeb =
  /(?<![\w-])(?:file|content|blob|ftp|smb|ssh|sms|tel|mailto|javascript|intent):(?:\/\/)?[^\s<>"'、，。；）\])]+|data:[\w+./-]+(?:;[\w=-]+)*,[^\s<>"'、，。；）\])]+/gi
const suffix = /[.,!;:]+$/
function pageAddress(token: string, style: LinkStyle) {
  if (style === 'omit' || token.length > 4096) return noUrl
  try {
    const u = new URL(/^https?:\/\//i.test(token) ? token : 'https://' + token)
    if (!/^https?:$/.test(u.protocol)) return noUrl
    const host = u.hostname
    if (
      !host.includes('.') ||
      /^(?:\d+\.){3}\d+$/.test(host) ||
      /(?:^|\.)(?:local|lan|internal|localhost|home)$/i.test(host)
    )
      return noUrl
    if (style === 'domain') return host
    const root = u.protocol + '//' + host
    let path = u.pathname
    for (let n = 0; n < 3 && path.includes('%'); n++) path = decodeURIComponent(path)
    // Remove encoded query/fragment delimiters as well as path-based
    // credentials and common opaque sharing identifiers. Never keep ports.
    path = path.split(/[?#;&]/)[0]
    if (
      path.length > 180 ||
      /[%@=<>\s[\]\\`"'，。；、]|\d{8,}|[\w-]{28,}|(?:^|\/)(?:token|secret|code|auth|sign|users?|profile|account|login|share|session|private|password|api[-_]?key)(?:[./_-]|$)/i.test(
        path,
      )
    )
      return root
    return root + (path === '/' ? '' : path)
  } catch {
    return noUrl
  }
}
function bare(value: string, style: LinkStyle) {
  return value.replace(web, (match) => {
    const trimmed = match.replace(suffix, '')
    let end = trimmed.length
    let extra = 0
    for (const ch of trimmed) extra += ch === ')' ? 1 : ch === '(' ? -1 : 0
    while (extra > 0 && trimmed[end - 1] === ')') {
      end--
      extra--
    }
    return pageAddress(trimmed.slice(0, end), style) + match.slice(end)
  })
}

const fieldLabels =
  '用户名|用户账号|用户帐号|登录名|登录账号|收件人|联系人|真实姓名|姓名|姓名拼音|名字|地址|住址|家庭住址|学号|工号|员工号|证件号码?|身份证(?:号码?)?|手机号?|移动电话|电话|联系方式|微信号?|邮箱|电子邮件|银行卡号?|支付账号|卡号|账号|帐号|账户|密码|口令|验证码|密钥|访问令牌|授权码|令牌|邀请码|通行码|提取码|用户ID|身份证明|QQ号?|username|user|user[-_ ]?id|full[-_ ]?name|account|mobile|telephone|phone|e-?mail|password|passcode|passwd|pwd|pin|api[-_ ]?key|private[-_ ]?key|client[-_ ]?secret|secret|access[-_ ]?token|refresh[-_ ]?token|authorization|cookie|session[-_ ]?id|token'
const sensitiveHeader = new RegExp(
  '^(?:' +
    fieldLabels +
    '|name|user|学生姓名|负责人|姓名或学号|学生编号|身份证件号码|student[-_ ]?id)(?:号|号码|信息|名称)?$',
  'i',
)
const namedValue = new RegExp(
  '(^|[^a-zA-Z0-9_])(' +
    fieldLabels +
    ')([ \\t"\\x27*_`】\\]]*(?:[:：=]|是|为)[ \\t]*)("[^"\\n]*"|\\x27[^\\x27\\n]*\\x27|`[^`\\n]*`|[^,，。；;|\\n\\r]+)',
  'gim',
)

function hard(value: string) {
  const cleaned = redact(redactShare(value))
    .replace(/\[已隐藏(?:令牌|授权)?\]/g, mask)
    .replace(/(?:\b(?:sk-|nap_|github_pat_|gh[pousr]_|xox[baprs]-)[a-z0-9._-]{6,})/gi, mask)
    .replace(/(?:^|(?<=\s))(?:Bearer|Basic)[ \t]+[a-z0-9._~+=/-]{5,}/gi, mask)
    .replace(
      /-{5}BEGIN [^-\r\n]*PRIVATE KEY-{5}[\s\S]*?(?:-{5}END [^-\r\n]*PRIVATE KEY-{5}|$)/gi,
      mask,
    )
    .replace(
      /(?:^|(?<=[\s"'(]))(?:[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|\/(?:home|Users|storage\/emulated)\/)[^\s"'，。;；|]+/gi,
      mask,
    )
    .replace(/[a-z0-9._%+-]{1,100}@(?:[a-z0-9-]{1,64}\.)+[a-z]{2,24}\b/gi, mask)
    .replace(/(?<!\d)(?:\d[ \t-]?){16}\d[\dxX](?!\d)|(?<!\d)(?:\d[ \t-]?){14,18}\d(?!\d)/g, mask)
    .replace(/(?<!\d)(?:\+?86[ \t.-]?)?1[3-9](?:[ \t.-]?\d){9}(?!\d)/g, mask)
    .replace(/(?<!\d)0\d{2,3}[- \t]\d{7,8}(?!\d)/g, mask)
    .replace(/(^|[\s，,、。])[＠@][\p{L}0-9_-]{2,40}/gu, (_, start) => start + mask)
  const labelled = cleaned.replace(
    namedValue,
    (_full: string, start: string, label: string, sep: string, raw: string) => {
      const quote = raw[0]
      const content = /^["'`]/.test(quote) && raw.at(-1) === quote ? quote + mask + quote : mask
      return start + label + sep + content
    },
  )
  return labelled.replace(
    /((?:用户名|登录名|帐号|账号|密码|口令|学号|工号|姓名|验证码|提取码|微信号|(?:^|\b)(?:username|password|passcode|api[-_]?key))[ \t]+)([^\s=:：，。；,;|]+)/gim,
    (_raw, prefix) => prefix + mask,
  )
}

function privateColumns(value: string) {
  if (!value.includes('|')) return value
  const lines = value.split('\n')
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].includes('|') || !separator(lines[i + 1])) continue
    const sensitive = parts(lines[i]).map((cell) =>
      sensitiveHeader.test(cell.replace(/[（(][^）)]*[）)]/g, '').replace(/[*`#\s：:]+/g, '')),
    )
    if (!sensitive.some(Boolean)) continue
    i++
    while (lines[i + 1]?.includes('|')) {
      const fields = parts(lines[++i])
      lines[i] = '| ' + fields.map((cell, j) => (sensitive[j] && cell ? mask : cell)).join(' | ') + ' |'
    }
  }
  return lines.join('\n')
}

/** Remove credentials and private URL components from the editable copy,
 * including when they occur inside a code sample. No URL is ever fetched. */
export function editable(text: string) {
  const clean = text
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\p{Cs}]/gu,
      '',
    )
    .replace(/[０-９＠]/g, (x) => x.normalize('NFKC'))
    .replace(/<(think|thinking|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(image, noImage)
    .replace(nonWeb, noUrl)
    .replace(/<a\s+[^>]*>([\s\S]*?)<\/a\s*>/gi, '$1')
  return privateColumns(hard(bare(clean, 'path')))
}

function displayLinks(text: string, style: LinkStyle) {
  let count = 0
  const mapped = text.replace(destination, (_match, label: string, target: string) => {
    if (!/^https?:\/\//i.test(target)) return label
    if (style === 'omit') {
      count++
      return /^https?:\/\//i.test(label) ? noUrl : label
    }
    return /^https?:\/\//i.test(label) ? target : label + '（' + target + '）'
  })
  const result = mapped.replace(web, (target) => {
    count++
    return bare(target, style)
  })
  return { value: result, count }
}

export function terms(input: string) {
  const names = [
    ...new Set(
      input
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length)
  if (names.length > maxWords || names.some((item) => item.length > 100))
    throw Error('每个遮盖词最多 100 字，最多 ' + maxWords + ' 个词。')
  const literal = names.map((s) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&'))
  return literal.length ? new RegExp(literal.join('|'), 'giu') : undefined
}
export function conceal(text: string, pattern?: RegExp) {
  return pattern
    ? text
        .split(mask)
        .map((piece) => piece.replace(pattern, mask))
        .join(mask)
    : text
}
export function prepare(rows: Excerpt[], style: Style): Content {
  if (!rows.length) throw Error('请先勾选至少一条消息。')
  if (rows.length > maxItems) throw Error('一次最多选择 ' + maxItems + ' 条消息，请分批制作。')
  if (rows.reduce((sum, row) => sum + row.text.length, 0) > maxCharacters)
    throw Error(
      '选中内容超过 ' + maxCharacters.toLocaleString('zh-CN') + ' 字符，请取用其中的段落或减少条目。',
    )
  let masks = 0,
    links = 0,
    images = 0,
    edits = 0
  const pattern = terms(style.words)
  function clean(value: string) {
    const result = displayLinks(editable(value), style.links)
    const text = conceal(hard(visibleText(result.value)), pattern).trim()
    masks += text.split(mask).length - 1
    images += text.split(noImage).length - 1
    links += result.count
    return text
  }
  const title = clean(style.title).replace(/\s+/g, ' ')
  const entries = rows.map((row, i) => {
    const text = clean(row.text)
    if (!text) throw Error('第 ' + (i + 1) + ' 条没有可用文字，请补充摘录或取消勾选。')
    if (row.edited) edits++
    return { role: row.role, text, partial: row.partial, edited: row.edited }
  })
  return { title, rows: entries, masks, links, edits, images }
}
