import type { Output } from '../model'
import { fileStem } from '../../studio/model'
import { verifiedFiles } from '../../sync/files/source'

export type Selection = { row: Output; name: string }
export type BatchOptions = { numbered: boolean; notes: boolean; inventory: boolean }
export type Member = { path: string; bytes: number; sha: string }
export type Draft = { selection: Selection; name: string; paths: string[]; folder: boolean }
export type Prepared = { items: Member[]; bytes: Uint8Array }
export type Part = { path: string; bytes: Uint8Array }
export const inventory = '交付清单.txt'
export const maxOutputs = 50

export const available = (row: Output) => row.type === 'files' || row.state === 'ready'
export const selectable = (row: Output) => (row.type === 'work' ? 'work-' + row.work.id : row.key)
export const isFolder = (row: Output) => row.type === 'files' && row.paths.length > 1
export function ending(row: Output) {
  if (isFolder(row)) return ''
  if (row.type === 'work') return '.' + row.format
  const name = row.name
  const at = name.lastIndexOf('.')
  return at > 0 ? name.slice(at) : ''
}
export function startName(row: Output) {
  const ext = isFolder(row) ? '.zip' : ending(row)
  return fileStem(
    ext && row.name.toLowerCase().endsWith(ext.toLowerCase()) ? row.name.slice(0, -ext.length) : row.name,
  )
}

const key = (path: string) => path.normalize('NFKC').toLowerCase()
export function packagePlan(rows: Selection[], opts: BatchOptions): Draft[] {
  if (!rows.length || rows.length > maxOutputs) throw Error('请选择 1 到 ' + maxOutputs + ' 项。')
  const seen = new Set<string>()
  const used = new Set<string>(opts.inventory ? [key(inventory)] : [])
  return rows.map((selection, i) => {
    const { row } = selection
    const id = selectable(row)
    if (seen.has(id)) throw Error('重复选择同一份作品，请只保留一项。')
    seen.add(id)
    if (!available(row)) throw Error('未找到《' + row.name + '》，请重新选择。')
    if (!selection.name.trim()) throw Error('请填写第 ' + (i + 1) + ' 项的交付名称。')
    const suffix = ending(row)
    const label = selection.name.trim()
    const clean = fileStem(
      suffix && label.toLowerCase().endsWith(suffix.toLowerCase()) ? label.slice(0, -suffix.length) : label,
    )
    const stem = (opts.numbered ? String(i + 1).padStart(2, '0') + ' ' : '') + clean
    let name = stem + suffix
    for (let n = 2; used.has(key(name)); n++) name = stem + ' (' + n + ')' + suffix
    used.add(key(name))
    const folder = isFolder(row)
    // Each source set has its own directory. Do not flatten or rename
    // its internal files because scripts and styles use relative URLs.
    const paths =
      folder && row.type === 'files' ? verifiedFiles(row.set.files).map((f) => name + '/' + f.path) : [name]
    return { selection, name, paths, folder }
  })
}
export function listText(items: Member[]) {
  return [
    '灵元 · 交付文件清单',
    '共 ' + items.length + ' 个文件，不含本清单。',
    '',
    ...items.flatMap((item) => [item.path, '字节数　' + item.bytes, 'SHA-256　' + item.sha, '']),
  ].join('\r\n')
}
