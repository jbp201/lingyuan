import { sensitiveParts } from '../shared/credential-preview'
import { object, type JSONMap } from './json'

export type VisibleMessage = { role: 'user' | 'assistant'; text: string; at: number }
type Role = VisibleMessage['role']
type Loss = { omitted: number; truncated: boolean }

const maxText = 256_000
const privateLine =
  /(?:\b(?:[\w-]{1,48}[_-])?(?:authorization|cookie|api[ _-]?key|(?:access|api|auth|refresh)[ _-]?token|new_api_refresh|token|password|passwd|secret|client[ _-]?secret)\b|密码|密钥|口令|令牌|验证码)["']?[ \t]*[=:：][ \t]*\S|(?:密码|密钥|口令|令牌|验证码)(?:为|是)[ \t]*[a-z0-9._-]{4,}/iu
const tokenText = /\b(?:sk-|nap_)[\w-]{8,}|\bbearer\s+\S+|\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}\b/iu
const media = /(?:file-service|sediment|attachment):\/\/|sandbox:\/mnt\/data\//iu
const service =
  /^(?:system|internal|context|analysis|reasoning|thoughts?|tool(?:_call|_output|_result)?)$/iu
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })

// Keep ordinary whitespace, fenced code and newlines intact. Never import
// a clipped message as if it were complete code, a key or an attachment.
export function visible(text: string, loss: Loss, limit = maxText) {
  if (text.length > limit) {
    loss.omitted++
    loss.truncated = true
    return ''
  }
  if (!text.trim()) return ''
  const clean = text.replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,
    '',
  )
  if (clean !== text) loss.omitted++
  text = clean
  const hidden =
    /<(\/?)(think|thinking|analysis|reasoning|tool_call|tool_response|tool_result)(?:\s[^>]{0,256})?>/gi
  const stack: string[] = []
  let keep = 0,
    out = ''
  for (const tag of text.matchAll(hidden)) {
    const kind = tag[2].toLowerCase()
    if (!tag[1]) {
      if (!stack.length) out += text.slice(keep, tag.index)
      stack.push(kind)
      loss.omitted++
    } else {
      if (stack.pop() !== kind) {
        loss.omitted++
        return ''
      }
      if (!stack.length) keep = tag.index! + tag[0].length
    }
  }
  if (stack.length) {
    loss.truncated = true
    return ''
  }
  if (keep) text = out + text.slice(keep)
  if (text.includes('![')) {
    text = text.replace(/!\[[^\]\r\n]{0,512}\][ \t]*\([^()\r\n]*\)/g, () => {
      loss.omitted++
      return ''
    })
  }
  // A bare data URL can span several lines. Do not retain a base64 tail.
  if (/data:(?:image|audio|video|application)\//iu.test(text)) {
    loss.omitted++
    return ''
  }
  if (media.test(text)) {
    // Retain the rest of a text answer, never a data URL, attachment
    // pointer or an embedded image reference.
    text = text
      .split('\n')
      .filter((line) => {
        if (!media.test(line)) return true
        loss.omitted++
        return false
      })
      .join('\n')
  }
  if (!text.trim()) return ''
  // Check the exact retained string, including text newly adjacent after
  // removing a hidden range. Do not split credentials or preserve prefixes.
  const probe = text.replace(/[\u200b\u2060\ufeff]/gu, '')
  if (privateLine.test(probe) || tokenText.test(probe) || sensitiveParts(probe).length) {
    loss.omitted++
    return ''
  }
  // Detach short JSON strings from the backing buffer of a large record.
  return decoder.decode(encoder.encode(text))
}

function concealed(m: JSONMap) {
  const meta = object(m.metadata)
  return [m, meta].some(
    (item) =>
      item &&
      (item.is_visually_hidden_from_conversation ||
        item.is_visible === false ||
        item.hidden === true ||
        (typeof item.message_type === 'string' && service.test(item.message_type)) ||
        item.is_user_system_message ||
        item.is_user_system_msg ||
        item.is_hidden ||
        item.is_internal ||
        item.is_system_message ||
        item.is_reasoning ||
        item.is_thought ||
        item.is_tool_call ||
        item.is_tool_output ||
        item.tool_call_id ||
        (Array.isArray(item.tool_calls) ? item.tool_calls.length : item.tool_calls) ||
        (item.recipient != null && item.recipient !== 'all') ||
        (item.channel != null && item.channel !== 'final')),
  )
}

function normalGPT(m: JSONMap, loss: Loss, emit: (role: Role, text: string) => void) {
  const author = object(m.author)
  const role = author?.role
  const content = object(m.content)
  if (
    (role !== 'user' && role !== 'assistant') ||
    concealed(m) ||
    !content ||
    concealed(content) ||
    (content.content_type !== 'text' && content.content_type !== 'multimodal_text')
  ) {
    loss.omitted++
    return
  }
  if (m.status != null && m.status !== 'finished_successfully') {
    loss.omitted++
    loss.truncated = true
    return
  }
  const parts = Array.isArray(content.parts) ? content.parts : [content.text]
  const text: string[] = []
  let gap = false
  for (const part of parts) {
    if (typeof part === 'string') {
      if (gap && text.length) text.push('\n')
      text.push(part)
      gap = false
    } else {
      gap = true
      loss.omitted++
    }
  }
  const files = object(m.metadata)?.attachments
  if (Array.isArray(files) && files.length && parts.every((v) => typeof v === 'string'))
    loss.omitted += files.length
  if (text.length) emit(role, text.join(''))
  else if (!parts.length) loss.omitted++
}

function normalDS(m: JSONMap, legacy: boolean, loss: Loss, emit: (role: Role, text: string) => void) {
  if (!Array.isArray(m.fragments) || concealed(m)) {
    loss.omitted++
    return
  }
  if (m.status !== 'FINISHED' && (!legacy || m.status != null)) {
    loss.omitted++
    if (m.status !== 'CONTENT_FILTER') loss.truncated = true
    return
  }
  // Some old mapping exports put both REQUEST and RESPONSE in one
  // unlabelled node. On v3 the node role and fragment must agree.
  const implicit = legacy && m.role == null
  const user = implicit || m.role === 'USER' || (legacy && m.role === 'user'),
    assistant = implicit || m.role === 'ASSISTANT' || (legacy && m.role === 'assistant')
  const template = m.fragments.some((f) => object(f)?.type === 'TEMPLATE_RESPONSE')
  let active: Role | undefined
  const parts: string[] = []
  function flush() {
    if (active) emit(active, parts.join(''))
    parts.length = 0
  }
  for (const part of m.fragments) {
    const f = object(part)
    const role =
      f?.type === 'REQUEST' && user
        ? 'user'
        : f?.type === 'RESPONSE' && assistant && !template
          ? 'assistant'
          : undefined
    if (!role || !f || typeof f.content !== 'string' || concealed(f)) {
      loss.omitted++
      continue
    }
    if (active !== role) flush()
    active = role
    parts.push(f.content)
  }
  flush()
  if (!m.fragments.length) loss.omitted++
}

export function texts(
  chain: JSONMap[],
  format: 'chatgpt' | 'legacy' | 'v3',
  loss: Loss,
  when: (message: JSONMap) => number,
) {
  const messages: VisibleMessage[] = []
  let hasPrompt = false
  for (const [index, m] of chain.entries()) {
    const next = chain[index + 1]
    // Losing a real prompt (for instance an image-only one) must not
    // silently attach its answer to an unrelated earlier question.
    const question =
      m.role === 'USER' ||
      (format === 'legacy' &&
        (m.role === 'user' ||
          (m.role == null &&
            Array.isArray(m.fragments) &&
            m.fragments.some((f) => object(f)?.type === 'REQUEST'))))
    if (question || (object(m.author)?.role === 'user' && !concealed(m))) hasPrompt = false
    if (format !== 'chatgpt' && next?.status === 'CONTENT_FILTER' && question) {
      loss.omitted++
      hasPrompt = false
      continue
    }
    const emit = (role: Role, value: string) => {
      if (role === 'user') hasPrompt = false
      if (role === 'assistant' && !hasPrompt) {
        loss.omitted++
        return
      }
      const text = visible(value, loss)
      if (!text) {
        if (!value.trim()) loss.omitted++
        return
      }
      messages.push({ role, text, at: when(m) })
      if (role === 'user') hasPrompt = true
    }
    if (format === 'chatgpt') normalGPT(m, loss, emit)
    else normalDS(m, format === 'legacy', loss, emit)
  }
  return messages
}
