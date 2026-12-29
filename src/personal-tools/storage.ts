import { id, scope } from '../core/app'
import { readData, commitParts, readParts } from '../core/storage'
import { checkedFiles, type Source } from '../delivery/files'

export type Version = {
  id: string
  number: number
  at: number
  entry: string
  paths: string[]
  bytes: number
}
export type SavedTool = {
  id: string
  title: string
  current: string
  serial: number
  versions: Version[]
  starred: boolean
  updated: number
}
type Shelf = SavedTool[]
const storage = (owner: string) => 'personal-tools/v1/' + owner

// The index contains names and version metadata only. Source files live in
// encrypted, account-scoped parts. Loading the toolbox never executes a tool.
export async function library(owner: string): Promise<Shelf> {
  const rows = await readData<Shelf>(storage(owner), [])
  if (owner !== scope()) throw Error('已切换资料空间，请重新打开工具箱。')
  return [...rows].sort((a, b) => Number(b.starred) - Number(a.starred) || b.updated - a.updated)
}
export const webFiles = (files: Source[]) => files.filter((f) => /\.html?$/iu.test(f.path))
export const defaultEntry = (files: Source[]) => {
  const html = webFiles(files)
  return (
    html.find((f) => /^index\.html?$/iu.test(f.path)) ??
    html.find((f) => /\/index\.html?$/iu.test(f.path)) ??
    html[0]
  )?.path
}
export const liveVersion = (tool: SavedTool) => tool.versions.find((v) => v.id === tool.current)!
export function toolName(raw: string) {
  const name = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  if (!name || name.length > 58) throw Error('请填写 1 到 58 个字符的名称。')
  return name
}

export async function loadVersion(owner: string, version: Version) {
  const files = (await readParts(storage(owner), [version.id])).get(version.id)
  if (owner !== scope()) throw Error('已切换资料空间。')
  if (!files) throw Error('这份版本已移除。')
  const content = checkedFiles(files)
  if (!webFiles(content).some((f) => f.path === version.entry)) throw Error('缺少选中的 HTML 入口。')
  return content
}

type Change =
  | { action: 'new'; title: string; entry: string; files: Source[] }
  | { action: 'update'; tool: SavedTool; entry: string; files: Source[] }
  | { action: 'rename'; tool: SavedTool; title: string }
  | { action: 'star' | 'remove'; tool: SavedTool }
  | { action: 'activate' | 'forget'; tool: SavedTool; version: string }
let queue: Promise<void> = Promise.resolve()
export function changeLibrary(owner: string, change: Change) {
  const tick = epoch
  const check = () => {
    if (scope() !== owner || tick !== epoch) throw Error('资料空间已切换，请重试。')
  }
  const pending = queue.then(async () => {
    check()
    const list = await library(owner)
    check()
    const tool = 'tool' in change ? list.find((t) => t.id === change.tool.id) : undefined
    if ('tool' in change && (!tool || tool.updated !== change.tool.updated))
      throw Error('工具内容已变化，请重新打开。')
    const changed = new Map<string, unknown | null>()
    const now = Math.max(Date.now(), (tool?.updated ?? 0) + 1)
    const title = 'title' in change ? toolName(change.title) : tool!.title
    const rows = list.filter((t) => t.id !== tool?.id)
    if (rows.some((t) => t.title === title))
      throw Error('已有同名工具。可以为原工具新增版本，或改用别的名称。')
    let next: SavedTool | undefined
    switch (change.action) {
      case 'new':
      case 'update': {
        const files = checkedFiles(change.files)
        if (!webFiles(files).some((f) => f.path === change.entry)) throw Error('请先选择一个 HTML 文件。')
        const bytes = files.reduce((sum, f) => sum + new TextEncoder().encode(f.text).length, 0)
        const current: Version = {
          id: id(),
          number: (tool?.serial ?? tool?.versions[0]?.number ?? 0) + 1,
          entry: change.entry,
          paths: files.map((f) => f.path),
          at: now,
          bytes,
        }
        next = {
          id: tool?.id ?? id(),
          title,
          current: current.id,
          serial: current.number,
          versions: [current, ...(tool?.versions ?? [])],
          starred: tool?.starred ?? false,
          updated: now,
        }
        changed.set(current.id, files)
        break
      }
      case 'rename':
        next = { ...tool!, title, updated: now }
        break
      case 'star':
        next = { ...tool!, starred: !tool!.starred, updated: now }
        break
      case 'remove':
        for (const v of tool!.versions) changed.set(v.id, null)
        break
      case 'activate':
      case 'forget': {
        const version = tool!.versions.find((v) => v.id === change.version)
        if (!version) throw Error('没有找到这个版本。')
        if (change.action === 'activate') {
          await loadVersion(owner, version)
          next = { ...tool!, current: version.id, updated: now }
        } else {
          if (version.id === tool!.current) throw Error('请先切换到其他版本，再移除当前版本。')
          next = { ...tool!, versions: tool!.versions.filter((v) => v.id !== version.id), updated: now }
          changed.set(version.id, null)
        }
        break
      }
    }
    check()
    if (next) rows.unshift(next)
    await commitParts(storage(owner), rows, changed)
    check()
    window.dispatchEvent(new Event('lingyuan:personal-tools'))
    return next
  })
  queue = pending.then(
    () => {},
    () => {},
  )
  return pending
}

let epoch = 0
window.addEventListener('lingyuan:scope-leave', () => {
  epoch++
})
window.addEventListener('lingyuan:flush', (event) => (event as CustomEvent).detail.waitUntil(queue))
