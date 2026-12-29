import type { Attachment } from '../core/types'

/** Read-only text captured for a specific job. No permission to edit the original survives here. */
export type LocalText = {
  id: string
  kind: 'file' | 'note' | 'studio'
  name: string
  size: number
  text: string
  excerpt?: boolean
}
export const textLimit = 120000
export const selectionLimit = 10
export function snapshotText(input: Attachment): LocalText {
  if (input.analysis || input.image || !input.text?.trim())
    throw Error('请选择可以提取文字的材料。图片可先在「随手扫描」中识别。')
  const cut = input.text.length > textLimit
  const text = cut ? input.text.slice(0, textLimit) + '\n[只保留前 12 万个字符。]' : input.text
  return {
    id: crypto.randomUUID(),
    kind: input.kind === 'studio' || input.kind === 'note' ? input.kind : 'file',
    name: input.name.trim().slice(0, 350) || '文字资料',
    size: new Blob([text]).size,
    text,
    excerpt: input.excerpt || cut || undefined,
  }
}
