import type { Bundle, Job, OutputRow } from './contracts'
import { MB } from './contracts'
import { localStamp } from '../core/filename'
import { indexName, keyOf, statuses } from './plan'

export type Format = 'zip' | 'xlsx' | 'csv'
export const mime: Record<Format, string> = {
  zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
}
export function uniqueName(format: Format, part?: number) {
  const stamp = localStamp()
  return (
    '灵元' +
    (format === 'zip' ? '整理' : '清单') +
    '_' +
    stamp +
    (part ? '_第' + String(part).padStart(2, '0') + '包' : '') +
    '_' +
    crypto.randomUUID().slice(0, 5) +
    '.' +
    format
  )
}
const safeCell = (value: string) => {
  const text = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ')
  return /^\s*[=+\-@]/.test(text.normalize('NFKC')) || /^[\r\n\t]/.test(text) ? "'" + text : text
}
export function notes(row: OutputRow, original = true) {
  return [
    row.state === 'included' && !row.part ? '超过单包限制，仅列清单' : '',
    row.state === 'duplicate' && !original ? '保留同组另一份' : row.detail,
    row.adjusted ? '已处理特殊字符或长度' : '',
    row.source.check === 'skipped' ? '未完整核对内容，按独立文件处理' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
function matrix(items: OutputRow[], original: boolean) {
  return [
    [
      '序号',
      ...(original ? ['原始相对路径'] : []),
      '整理后路径',
      '状态',
      '分类目录',
      '类型',
      '扩展名',
      '大小（字节）',
      '归档日期',
      '日期来源',
      '同内容份数',
      'ZIP 分包',
      '说明',
    ],
    ...items.map((row, i) =>
      [
        i + 1,
        ...(original ? [row.source.path] : []),
        row.path,
        statuses[row.state],
        row.folder || '根目录',
        row.source.type,
        row.source.extension || '无',
        row.source.size,
        row.date || '日期未知',
        row.via === 'name' ? '文件名' : row.via === 'modified' ? '修改时间' : '未知',
        row.count ?? '',
        row.part ?? '',
        notes(row, original),
      ].map((cell) => (typeof cell === 'string' ? safeCell(cell) : cell)),
    ),
  ]
}

export function csv(items: OutputRow[], original = true) {
  const rows = matrix(items, original)
  const text = rows
    .map((row) =>
      row
        .map((value) =>
          typeof value === 'string' ? '"' + value.replaceAll('"', '""') + '"' : String(value),
        )
        .join(','),
    )
    .join('\r\n')
  return new TextEncoder().encode('\uFEFF' + text + '\r\n')
}
const yieldUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export async function spreadsheet(items: OutputRow[], original: boolean, job: Job) {
  const { default: Excel } = await import('exceljs')
  job.signal.throwIfAborted()
  const workbook = new Excel.Workbook()
  workbook.creator = '灵元'
  workbook.lastModifiedBy = '灵元'
  const groups = [
    ['整理清单', items.filter((item) => item.state === 'included')],
    ['排除项', items.filter((item) => item.state !== 'included')],
  ] as const
  let done = 0
  for (const [name, rows] of groups) {
    if (!rows.length) continue
    const sheet = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }],
      properties: { defaultRowHeight: 21 },
    })
    const values = matrix(rows, original)
    const widths = [9, ...(original ? [46] : []), 48, 14, 24, 17, 13, 17, 16, 14, 14, 12, 46]
    widths.forEach((width, i) => {
      sheet.getColumn(i + 1).width = width
    })
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: widths.length } }
    for (let i = 0; i < values.length; i++) {
      job.signal.throwIfAborted()
      const row = sheet.addRow(values[i])
      if (!i) {
        row.height = 28
        row.eachCell((cell) => {
          cell.font = { name: 'Microsoft YaHei', bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: name === '整理清单' ? 'FF5149D7' : 'FF985028' },
          }
          cell.alignment = { horizontal: 'left', vertical: 'middle' }
        })
        continue
      }
      done++
      row.alignment = { vertical: 'middle' }
      if (i % 2 === 0) row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4FA' } }
      if (i % 130 === 0) {
        job.progress({ step: '编制工作簿', done, count: items.length })
        await yieldUI()
      }
    }
  }
  job.progress({ step: '生成 Excel 清单', done, count: items.length })
  const bytes = await workbook.xlsx.writeBuffer()
  job.signal.throwIfAborted()
  return new Uint8Array(bytes)
}

export async function bundle(part: Bundle, original: boolean, cap: number, job: Job) {
  const { Zip, ZipDeflate, ZipPassThrough } = await import('fflate')
  const chunks: Uint8Array[] = []
  let size = 0,
    complete = false
  const seen = new Set([keyOf(indexName)])
  const zip = new Zip((error, chunk, final) => {
    if (error) throw error
    size += chunk.byteLength
    if (size > cap) throw new Error('当前分包超出容量限制，请减少文件数量或只导出清单。')
    complete = final
    chunks.push(chunk)
  })
  const update = (name: string, done: number) =>
    job.progress({ step: '写入压缩包', done, count: part.bytes || 1, name })
  let done = 0
  try {
    job.signal.throwIfAborted()
    const manifest = new ZipDeflate(indexName, { level: 3 })
    zip.add(manifest)
    manifest.push(csv(part.rows, original), true)
    for (const [index, item] of part.rows.entries()) {
      const { source, path } = item
      const { file } = source
      if (
        !file ||
        item.state !== 'included' ||
        item.part !== part.number ||
        !path ||
        path.startsWith('/') ||
        path.split('/').some((p) => p === '.' || p === '..' || !p) ||
        seen.has(keyOf(path))
      )
        throw new Error('文件路径发生冲突，请刷新整理预览。')
      seen.add(keyOf(path))
      job.signal.throwIfAborted()
      const entry = /\.(?:txt|md|json|csv|tsv|bib|ris|html?|css|js|ts|py|tex|xml)$/i.test(path)
        ? new ZipDeflate(path, { level: 3 })
        : new ZipPassThrough(path)
      if (source.modified) {
        const yr = new Date(source.modified).getFullYear()
        if (yr >= 1980 && yr < 2108) entry.mtime = new Date(source.modified)
      }
      zip.add(entry)
      if (!file.size) entry.push(new Uint8Array(), true)
      for (let offset = 0; offset < file.size; offset += MB) {
        job.signal.throwIfAborted()
        const end = Math.min(offset + MB, file.size)
        const sourceChunk = await file
          .slice(offset, end)
          .arrayBuffer()
          .catch(() => {
            throw new Error('无法读取“' + source.name + '”，请重新选择原件或在预览中取消勾选。')
          })
        job.signal.throwIfAborted()
        if (sourceChunk.byteLength !== end - offset)
          throw new Error('“' + source.name + '”读取不完整，未生成压缩包。')
        entry.push(new Uint8Array(sourceChunk), end === file.size)
        done += sourceChunk.byteLength
        if (file.size >= MB) update(source.name, done)
        if (offset && offset % (4 * MB) === 0) await yieldUI()
      }
      if (index % 24 === 0) {
        update(source.name, done)
        await yieldUI()
      }
    }
    job.signal.throwIfAborted()
    zip.end()
    if (!complete) throw new Error('压缩包尚未写完，请重新尝试。')
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return bytes
  } finally {
    if (!complete) zip.terminate()
    chunks.length = 0
  }
}
