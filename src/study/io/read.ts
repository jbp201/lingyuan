import { parseCards } from './cards'
import { textReader, type SheetReader } from './tables'

export type Loaded =
  | ({ kind: 'cards' } & ReturnType<typeof parseCards>)
  | { kind: 'table'; title: string; reader: SheetReader; delimiter: string }

export const accepted =
  '.lycards.json,.json,.tsv,.csv,.xlsx,text/csv,text/tab-separated-values,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function decode(bytes: Uint8Array, json: boolean) {
  const read = (name: string) => new TextDecoder(name, { fatal: true }).decode(bytes)
  const utf16 =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : ''
  try {
    if (utf16 && !json) return { text: read(utf16), encoding: utf16.toUpperCase() }
    try {
      return { text: read('utf-8'), encoding: 'UTF-8' }
    } catch {
      if (json || (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191)) throw Error()
      return { text: read('gb18030'), encoding: 'GB18030' }
    }
  } catch {
    throw new Error('无法读取文件编码，请另存为 UTF-8 后再试。')
  }
}

export async function loadCards(file: File, signal: AbortSignal): Promise<Loaded> {
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  if (!ext || !['json', 'csv', 'tsv', 'xlsx'].includes(ext) || !file.name.includes('.'))
    throw new Error('请选择 .lycards.json、CSV、TSV 或 XLSX 文件。')
  const cap = ext === 'json' ? 64 : 16
  if (!file.size) throw new Error('文件为空，请重新选择。')
  if (file.size > cap * 1024 * 1024) throw new Error('文件超过 ' + cap + ' MiB，请拆分后再导入。')
  signal.throwIfAborted()
  let buffer: ArrayBuffer
  try {
    buffer = await file.arrayBuffer()
  } catch {
    throw new Error('文件读取失败，请检查本机文件权限或重新选择。')
  }
  signal.throwIfAborted()
  if (buffer.byteLength !== file.size) throw new Error('文件没有完整读入，请重新选择。')
  const bytes = new Uint8Array(buffer)
  const stem = file.name.replace(/\.[^.]+$/u, '').trim()
  const title = stem && stem.length <= 80 ? stem : '导入的学习卡片'
  const archive = bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4
  if (ext === 'xlsx') {
    if (!archive) throw new Error('找不到 XLSX 文件头，请先另存为未加密的 Excel 工作簿。')
    const { excelReader } = await import('./excel-reader')
    signal.throwIfAborted()
    return { kind: 'table', title, reader: excelReader(bytes), delimiter: '' }
  }
  if (archive) throw new Error('无法把压缩包当作卡片文本打开。')
  const { text, encoding } = decode(bytes, ext === 'json')
  if (text.includes('\0')) throw new Error('文本含无效空字符，请检查编码和文件格式。')
  if (ext === 'json') return { kind: 'cards', ...parseCards(text) }
  return { kind: 'table', title, reader: textReader(text, encoding), delimiter: ext === 'tsv' ? '\t' : '' }
}
