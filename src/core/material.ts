import { id, scope, show, toast, ui } from './app'
import type { Attachment, Note } from './types'
import { base64Encode } from '../shared/lan'

export const attachmentTypes =
  '.docx,.pptx,.xlsx,.txt,.md,.csv,.tsv,.json,.py,.css,.js,.ts,.html,.tex,.bib,.ris,.pdf,.png,.jpg,.jpeg,.webp,.gif'
export function selected(file: Attachment) {
  const current = ui().attachments
  if (current.some((c) => c.id === file.id)) return
  if (current.length >= 10) throw new Error('每次最多加入 10 份材料')
  show({ attachments: [...current, file], activeDialog: undefined })
}
export function attachNote(note: Note) {
  selected({
    id: note.id,
    name: note.title,
    size: new Blob([note.content]).size,
    text: note.content,
    kind: 'note',
  })
}
export async function attachStudio(itemId: string, name: string) {
  const { readStudioText } = await import('../studio/library')
  const text = await readStudioText(itemId, scope())
  if (!text.trim()) throw new Error('该作品暂时没有可读取的文字')
  selected({ id: itemId, name, text, size: new Blob([text]).size, kind: 'studio' })
}
export async function asMaterial(file: File): Promise<Attachment> {
  const { name, size } = file
  if (size > 50 * 1024 * 1024) throw new Error(name + ' 超过 50 MB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (/\.(?:png|jpe?g|gif|webp)$/i.test(name)) {
    if (size > 8 * 1024 * 1024) throw new Error('图片需小于 8 MB')
    const mime = name.toLowerCase().split('.').pop()?.replace('jpg', 'jpeg')
    return {
      id: id(),
      name,
      size,
      kind: 'image',
      image: 'data:image/' + mime + ';base64,' + base64Encode(bytes),
    }
  }
  let text: string
  if (/\.pdf$/i.test(name)) {
    const { pdfText } = await import('../studio/pdf/pdf')
    text = await pdfText(bytes, 140000)
  } else if (/\.(docx|pptx|xlsx|bib|ris)$/i.test(name)) {
    const { fileContent } = await import('../studio/ingest')
    const { contentText } = await import('../studio/library')
    text = contentText(await fileContent({ name, bytes }))
  } else {
    if (bytes.subarray(0, 8192).includes(0) && !(bytes[0] === 255 && bytes[1] === 254))
      throw new Error(name + ' 的格式暂不支持')
    text = new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8').decode(bytes)
  }
  if (!text.trim()) throw new Error(name + ' 没有找到可读取的文字')
  if (text.length > 120000) {
    text = text.slice(0, 120000) + '\n[仅载入前 12 万字，余下部分未提交。]'
    toast(name + ' 已截取前 12 万字')
  }
  return { id: id(), name, size, text, kind: 'file' }
}
export async function loadAttachments(files: File[]) {
  const start = scope()
  for (const file of files) {
    const material = await asMaterial(file)
    if (start !== scope()) return
    selected(material)
  }
}
