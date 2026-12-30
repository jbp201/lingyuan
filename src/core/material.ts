import { id, scope, show, toast, ui, newChat, useStoreStatus } from './app'
import type { Attachment, Note } from './types'
import { base64Encode } from '../shared/lan'
import { rememberOriginal } from '../pdf-plans/draft'

export const attachmentTypes =
  '.docx,.pptx,.xlsx,.txt,.md,.csv,.tsv,.json,.py,.css,.js,.ts,.html,.tex,.bib,.ris,.pdf,.png,.jpg,.jpeg,.webp,.gif'
export function selected(file: Attachment) {
  const current = ui().attachments
  if (current.some((m) => !!m.analysis !== !!file.analysis))
    throw new Error('本机分析表不能与普通上传文件混合，请单独发起。')
  if (file.analysis && current.length >= 3) throw new Error('最多选择 3 张本机分析表。')
  if (current.some((c) => c.id === file.id)) {
    show({ attachments: current.map((c) => (c.id === file.id ? file : c)), activeDialog: undefined })
    toast('已用本次选择更新草稿中的材料。')
    return
  }
  if (current.length >= 10) throw new Error('每次最多加入 10 份材料')
  show({ attachments: [...current, file], activeDialog: undefined })
}
export function attachNote(note: Note) {
  if (!note.content.trim()) throw new Error('这条笔记还没有可引用的正文。')
  selected({
    id: note.id,
    name: note.title,
    size: new Blob([note.content]).size,
    text: note.content,
    kind: 'note',
  })
}
export async function studioMaterial(itemId: string, name: string): Promise<Attachment> {
  const owner = scope()
  const { readStudioText, loadWork, flushStudioItem, contentText } = await import('../studio/library')
  await flushStudioItem(itemId, owner)
  const { content, revision } = await loadWork(itemId, owner)
  const kind = content.kind
  const full =
    content.kind === 'document'
      ? content.text
      : content.kind === 'pdf'
        ? await readStudioText(itemId, owner)
        : contentText(content)
  if (scope() !== owner) throw new Error('请在当前账号下重新选择作品。')
  if (!full.trim()) throw new Error('该作品暂时没有可读取的文字')
  const text =
    full.length > 100000 ? full.slice(0, 100000) + '\n[材料较长，仅提供前 100000 个字符。]' : full
  const work =
    kind === 'document' || kind === 'sheet' || kind === 'slides'
      ? ({ owner, revision, kind } as const)
      : undefined
  return { id: itemId, name, text, work, size: new Blob([text]).size, kind: 'studio' }
}
export async function attachStudio(itemId: string, name: string) {
  const { thread, page } = ui()
  const file = await studioMaterial(itemId, name)
  if (ui().thread !== thread || ui().page !== page) throw new Error('对话已切换，请重新选择作品。')
  selected(file)
}
export async function reviseInChat(itemId: string, title: string) {
  const file = await studioMaterial(itemId, title)
  if (!file.work) throw new Error('请选择文稿、工作簿或演示。')
  const skillId =
    file.work.kind === 'sheet' ? 'spreadsheet' : file.work.kind === 'slides' ? 'slides' : 'office-clerk'
  const prompt = '请修订所选作品《' + title + '》，保留原件并先展示差异。我的具体要求是'
  newChat(prompt, { mode: 'execute', skillId })
  selected(file)
}
export async function asMaterial(
  file: File,
  keepPdf = false,
  onTruncated = () => toast(file.name + ' 已截取前 12 万字'),
): Promise<Attachment> {
  // Scope object identity also catches leaving an account and returning to it
  // before a slow decoder resolves. Never show an old file name in a new session.
  const session = useStoreStatus.getState()
  try {
    let truncated = false
    const value = await readMaterial(file, keepPdf, () => {
      truncated = true
    })
    if (useStoreStatus.getState() === session) {
      if (truncated && session.ready) onTruncated()
      return value
    }
  } catch (e) {
    if (useStoreStatus.getState() === session) throw e
  }
  throw new Error('资料空间已变化，请重新选择材料。')
}
async function readMaterial(file: File, keepPdf: boolean, truncate: () => void): Promise<Attachment> {
  const owner = scope()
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
    truncate()
  }
  const material: Attachment = { id: id(), name, size, text, kind: 'file' }
  if (keepPdf) rememberOriginal(owner, material, bytes)
  return material
}
export async function loadAttachments(files: File[]) {
  const start = scope()
  const { thread, page } = ui()
  for (const file of files) {
    const material = await asMaterial(file, true)
    if (start !== scope()) return
    if (thread !== ui().thread || page !== ui().page) throw new Error('已切换对话，未加入余下材料。')
    selected(material)
  }
}
