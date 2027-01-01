export type Format = 'svg' | 'html' | 'markdown' | 'text'

export function formatOf(file: File): Format | undefined {
  // An explicit extension, including a corrected copy name, takes precedence.
  // "image/*" alone does not identify XML and "text/*" does not identify a webpage.
  const ext = /\.([^.]+)$/u.exec(file.name)?.[1]?.toLowerCase()
  if (ext === 'svg') return 'svg'
  if (ext === 'html' || ext === 'htm') return 'html'
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'txt') return 'text'
  if (ext && ext !== 'tmp' && ext !== 'bin') return
  switch (file.type.split(';')[0].trim().toLowerCase()) {
    case 'image/svg+xml':
      return 'svg'
    case 'text/html':
      return 'html'
    case 'text/markdown':
    case 'text/x-markdown':
      return 'markdown'
    case 'text/plain':
      return 'text'
  }
}

export const previewName: Record<Format, string> = {
  svg: '查看 SVG 图像',
  html: '查看网页源码',
  markdown: '阅读 Markdown',
  text: '阅读文本',
}

export async function decode(file: File, legacy: boolean) {
  if (!file.size) throw Error('文件为空，请重新选择。')
  if (file.size > 2 * 1024 * 1024) throw Error('本机快速查看支持 2 MB 以内的文件，可返回选择其他打开方式。')
  const data = new Uint8Array(await file.arrayBuffer())
  const utf16 =
    data[0] === 255 && data[1] === 254 ? 'utf-16le' : data[0] === 254 && data[1] === 255 ? 'utf-16be' : ''
  if (!utf16 && data.includes(0)) throw Error('文件包含二进制内容，请检查格式和扩展名。')
  const encoding = utf16 || (legacy ? 'gb18030' : 'utf-8')
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(data)
  } catch {
    if (encoding === 'utf-8') return
    throw Error('无法解码文字，请将文件转为 UTF-8 后再试。')
  }
  if (!text.trim()) throw Error('文件中没有可读内容。')
  if (/[\x00-\x08\x0b\x0e-\x1f]/u.test(text)) throw Error('内容不像文本，请检查文件格式。')
  return { text, encoding }
}
