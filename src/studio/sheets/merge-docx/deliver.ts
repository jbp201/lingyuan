import { zipSync } from 'fflate'
import { fileLimit } from '../../ingest'
import type { Services } from '../../shared'
import { delimited } from '../delimited'
import { fillText, type WordTemplate } from '../word-merge'
import type { Entry } from './roster'

export type Output = 'current' | 'zip' | 'csv'
const maxBatch = 90_000_000
export function limit(template: WordTemplate, rows: Entry[], kind: Output) {
  if (!rows.length) return '请先勾选可用行。'
  if (kind === 'zip' && (rows.length > 250 || rows.length * template.bytes > maxBatch))
    return '套打包最多 250 份、90 MB。请减少勾选或缩小模板图片。'
  let count = 0
  for (const entry of rows) {
    if (entry.problems.length || template.keys.some((key) => !entry.record.has(key)))
      return '第 ' + (entry.row + 1) + ' 行仍有字段待核对。'
    try {
      count += template.check(entry.record)
    } catch (e) {
      return '第 ' + (entry.row + 1) + ' 行 · ' + (e instanceof Error ? e.message : '套用失败')
    }
    if (count > 20_000_000) return '预计输出文字过多，请减少勾选。'
  }
  return ''
}
export async function deliver(
  kind: Output,
  template: WordTemplate,
  rows: Entry[],
  title: string,
  save: Services['save'],
  check: () => void,
  progress: (title: string) => void,
) {
  check()
  const message = limit(template, rows, kind)
  if (message) throw Error(message)
  const next = async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    check()
  }
  const write = async (
    name: string,
    format: Parameters<Services['save']>[1],
    data: string | Uint8Array,
  ) => {
    await next()
    progress('等待保存…')
    await save(name, format, data)
  }
  const one = (entry: Entry) => {
    const file = template.render(entry.record)
    if (file.byteLength > fileLimit) throw Error('单份文档超过 50 MB，请缩小模板图片。')
    return file
  }
  await next()
  if (kind === 'current') return write(rows[0].stem, 'docx', one(rows[0]))
  const name = title + ' · 批量通知'
  const table = [['数据行', '标识', '通知内容']]
  const files: Record<string, Uint8Array> = {}
  let size = 0,
    at = performance.now()
  for (const [i, entry] of rows.entries()) {
    check()
    if (kind === 'csv')
      table.push([String(entry.row + 1), entry.name, fillText(template.preview, entry.record)])
    else {
      const file = one(entry)
      size += file.byteLength
      if (size > maxBatch) throw Error('套打包超过 90 MB，请分批勾选或缩小模板图片。')
      files[entry.stem + '.docx'] = file
    }
    if (performance.now() - at > 20) {
      progress('正在生成 ' + (i + 1) + ' / ' + rows.length)
      await next()
      at = performance.now()
    }
  }
  if (kind === 'csv') return write(name, 'csv', '\uFEFF' + delimited(table, ',', true))
  if (Object.keys(files).length !== rows.length) throw Error('文件名重复，请核对名单。')
  progress('正在打包…')
  await next()
  const bytes = zipSync(files, { level: 0 })
  if (bytes.byteLength > maxBatch) throw Error('套打包超过 90 MB，请减少勾选。')
  return write(name, 'zip', bytes)
}
