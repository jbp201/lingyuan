import { scope, threadById } from '../../core/app'
import { flushStudioItem, loadWork, changeEvent } from '../../studio/library'
import { renderFile } from '../../studio/files'
import type { FileFormat } from '../../studio/ingest'
import { verifiedFiles, identical } from '../../sync/files/source'
import { digest } from '../../transfer/shared'
import { isAndroid } from '../../platform'
import type { Output } from '../model'
import {
  inventory,
  listText,
  type BatchOptions,
  type Draft,
  type Member,
  type Part,
  type Prepared,
} from './naming'

const limit = isAndroid ? 64 : 128
const fileBudget = limit * 1024 * 1024
export function stillCurrent(row: Output) {
  const t = threadById(row.thread.id)
  if (!t || t.origin || row.thread.created !== t.created || !!t.private !== !!row.thread.private)
    return false
  const m = t.entries.find((e) => e.id === row.entryId && e.role === 'assistant')
  if (row.type === 'work')
    return !!m?.artifacts?.some((x) => x.id === row.work.id && x.kind === row.work.kind)
  const set = m?.outputs?.find((s) => s.id === row.set.id)
  return !!set && (row.set === set || identical(row.set, set))
}
function compress(parts: Part[], signal: AbortSignal) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./compress.worker.ts', import.meta.url), { type: 'module' })
  let stop: () => void
  return new Promise<Uint8Array>((resolve, reject) => {
    stop = () => reject(signal.reason)
    worker.onerror = (err) => {
      err.preventDefault()
      reject(Error('本地打包进程中断，请减少文件后再试。'))
    }
    worker.onmessage = ({ data }) => {
      if (data?.bytes instanceof Uint8Array && data.bytes.length) resolve(data.bytes)
      else reject(Error(data.error || '未能生成文件包。'))
    }
    signal.addEventListener('abort', stop, { once: true })
    // Every buffer belongs to this export. Never detach an open editor's data.
    worker.postMessage(
      parts,
      parts.map((p) => p.bytes.buffer),
    )
  }).finally(() => {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  })
}

export async function assemblePackage(
  owner: string,
  items: Draft[],
  opts: BatchOptions,
  signal: AbortSignal,
  progress: (n: number, label: string) => void,
): Promise<Prepared> {
  const parts: Part[] = []
  const members: Member[] = []
  const encoder = new TextEncoder()
  let amount = 0
  let changed = false
  const update = (event: Event) => {
    const record = (event as CustomEvent<{ scope: string; id: string }>).detail
    if (
      record.scope === owner &&
      items.some((t) => t.selection.row.type === 'work' && t.selection.row.work.id === record.id)
    )
      changed = true
  }
  function check() {
    signal.throwIfAborted()
    if (scope() !== owner) throw Error('资料空间已切换。')
    if (changed) throw Error('选中的作品已更新，请回到列表重新核对。')
  }
  async function add(path: string, original: Uint8Array) {
    check()
    if (!original.length && !path.includes('/')) throw Error('导出结果为空，请核对这份作品。')
    amount += original.byteLength
    if (amount > fileBudget) throw Error('内容超过 ' + limit + ' MB，请分成几个文件包。')
    const bytes = Uint8Array.from(original)
    if (opts.inventory) members.push({ path, sha: await digest(bytes), bytes: bytes.length })
    else members.push({ path, sha: '', bytes: bytes.length })
    parts.push({ path, bytes })
  }
  window.addEventListener(changeEvent, update)
  try {
    for (const [i, item] of items.entries()) {
      const { row } = item.selection
      check()
      progress(i + 1, item.name)
      if (!stillCurrent(row)) throw Error('《' + row.name + '》的原消息已更改，请重新选择。')
      try {
        if (row.type === 'files') {
          const files = verifiedFiles(row.set.files)
          for (const [n, file] of files.entries()) await add(item.paths[n], encoder.encode(file.text))
        } else {
          await flushStudioItem(row.work.id, owner)
          check()
          const work = await loadWork(row.work.id, owner)
          if (
            work.kind !== row.work.kind ||
            work.id !== row.work.id ||
            work.title !== row.work.title ||
            (row.modified !== undefined && work.updatedAt !== row.modified)
          )
            throw Error('作品已更改，请在文件列表重新核对。')
          if (!opts.notes && work.content.kind === 'slides') {
            work.content = {
              ...work.content,
              slides: work.content.slides.map((s) => ({ ...s, notes: '' })),
            }
          }
          check()
          await add(item.name, await renderFile(work, row.format as FileFormat, owner))
        }
      } catch (err) {
        check()
        throw Error(
          '《' + item.name + '》未能加入。' + (err instanceof Error ? err.message : '请检查原件。'),
        )
      }
    }
    check()
    if (opts.inventory) await add(inventory, encoder.encode('\uFEFF' + listText(members)))
    progress(items.length, '生成 ZIP')
    const bytes = await compress(parts, signal)
    check()
    if (items.some((item) => !stillCurrent(item.selection.row))) throw Error('所选内容已改变，请重新核对。')
    return { bytes, items: members }
  } finally {
    window.removeEventListener(changeEvent, update)
  }
}
