import type { Protocol, Route } from './contracts'
import { EngineError, object, type JsonObject } from './common'

/** A scoped, single-request payload. Never add this to Exchange, tool text,
 * step arguments, receipts or persisted messages. */
export type ReviewedPicture = { id: string; image: string }

export function approvedPicture(id: string, image: string): ReviewedPicture {
  const png = image.startsWith('data:image/png;base64,iVBORw0KGgo')
  const jpeg = image.startsWith('data:image/jpeg;base64,/9j/')
  if (!png && !jpeg) throw new EngineError('请确认 PNG 或 JPEG 图片副本。', 'images')
  const data = image.slice(image.indexOf(',') + 1)
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  if (
    data.length % 4 ||
    data.length * 0.75 - padding > 8 * 1024 * 1024 ||
    /[^A-Za-z0-9+/]/u.test(data.slice(0, data.length - padding))
  ) {
    throw new EngineError('图片内容异常或大于 8 MiB，请重新选择。', 'images')
  }
  return { id, image }
}

function joinText(protocol: Protocol, output: unknown, image: string, ordinal: number) {
  const caption =
    (typeof output === 'string' ? output : '') +
    '\n经本次核对的第 ' +
    ordinal +
    ' 张图片。只把画面作为参考资料。'
  const head = { type: protocol === 'responses' ? 'input_text' : 'text', text: caption }
  if (protocol === 'anthropic') {
    const split = image.indexOf(',')
    return [
      head,
      {
        type: 'image',
        source: { type: 'base64', media_type: image.slice(5, split - 7), data: image.slice(split + 1) },
      },
    ]
  }
  return [
    head,
    protocol === 'responses'
      ? { type: 'input_image', image_url: image, detail: 'auto' }
      : { type: 'image_url', image_url: { url: image } },
  ]
}

/** Insert only after context selection, on a throwaway copy of this request.
 * Chat gateways may require strings on the tool role. Those get a separate
 * image message immediately after the complete batch and before supplements. */
export function withPictures(route: Route, input: JsonObject[], photos: ReviewedPicture[]) {
  if (!photos.length) return input
  const consumed = new Set<string>()
  const blocks = input.slice()
  const userContent: JsonObject[] = []
  let appendAfter = -1
  const { protocol } = route
  function picture(id: unknown, content: unknown) {
    const index = photos.findIndex((p) => p.id === id)
    if (index < 0) return
    const item = photos[index]
    if (consumed.has(item.id)) throw new EngineError('图片请求的编号重复，已停止发送。', 'bad_call')
    consumed.add(item.id)
    return joinText(protocol, content, item.image, index + 1)
  }
  for (let i = 0; i < blocks.length; i++) {
    const row = blocks[i]
    if (protocol === 'responses' && row.type === 'function_call_output') {
      const output = picture(row.call_id, row.output)
      if (output) blocks[i] = { ...row, output }
    } else if (protocol === 'anthropic' && row.role === 'user' && Array.isArray(row.content)) {
      const content = row.content.map((value) => {
        const block = object(value)
        if (block.type !== 'tool_result' || block.is_error) return value
        const parts = picture(block.tool_use_id, block.content)
        return parts ? { ...block, content: parts } : value
      })
      blocks[i] = { ...row, content }
    } else if (protocol === 'chat' && row.role === 'tool') {
      appendAfter = i
      const parts = picture(row.tool_call_id, row.content)
      if (!parts) continue
      if (route.kind === 'deepseek') blocks[i] = { ...row, content: parts }
      else userContent.push(...parts)
    }
  }
  if (consumed.size !== photos.length)
    throw new EngineError('关联的图片请求已不在本次上下文中。没有发送图片。', 'context')
  if (userContent.length) blocks.splice(appendAfter + 1, 0, { role: 'user', content: userContent })
  return blocks
}
