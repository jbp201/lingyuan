import type { FileSnapshot, SourceFile } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { parentPath, utf8 } from '../files'
import { supported, type Scope } from './protocol'

export type ProjectSources = Awaited<ReturnType<typeof projectSources>>

// The worker never receives a file-system bridge. It can only request an exact relative path
// from this invocation's source list. Agent checks use persisted text and ignore private drafts.
export async function projectSources(
  workspace: CodeWorkspace,
  active: SourceFile,
  signal: AbortSignal,
  scope: Scope,
  savedOnly: boolean,
  memory?: FileSnapshot[],
) {
  const opened = workspace.project
  if (!opened) throw new Error('请选择代码项目。')
  const { lease } = opened
  signal.throwIfAborted()
  if (!memory) await workspace.refresh()
  workspace.assertCurrent(lease)
  const inventory = workspace.getState()
  const mobile = matchMedia('(pointer: coarse)').matches
  const fileLimit = mobile ? 90 : 220
  const byteLimit = mobile ? 2_500_000 : 5_000_000
  const local = new Map(memory?.map((file) => [file.path, file]))
  const tabs = new Map<string, SourceFile>()
  if (!savedOnly) for (const tab of inventory.tabs) tabs.set(tab.path, tab)
  tabs.set(active.path, active)
  const files = memory ?? inventory.files
  const allowed = (path: string) => supported(path) || /^(?:js|ts)config\.json$/i.test(path)
  const sources: SourceFile[] = []
  const folder = parentPath(active.path)
  const prioritize = (path: string) =>
    path === active.path
      ? 0
      : /config\.json$/i.test(path)
        ? 1
        : tabs.has(path)
          ? 2
          : parentPath(path) === folder
            ? 3
            : 4
  const paths = [...new Set([active.path, ...tabs.keys(), ...files.map((file) => file.path)])]
    .filter(allowed)
    .sort((a, b) => prioritize(a) - prioritize(b))
  const available = new Set(paths)
  let size = 0
  const notes: string[] = []
  if (inventory.truncated) notes.push('当前目录树太大，可能缺少部分项目文件。')
  if (!savedOnly && inventory.tabs.some((tab) => tab.base?.text !== tab.text))
    notes.push('打开的文件按编辑器内的最新内容检查。')
  async function load(request: string[]) {
    signal.throwIfAborted()
    const allowed = request.filter((path) => available.delete(path))
    const subset = allowed.slice(0, fileLimit - sources.length)
    let skipped = allowed.length - subset.length
    for (let start = 0; start < subset.length; start += 4) {
      signal.throwIfAborted()
      const items = await Promise.all(
        subset.slice(start, start + 4).map(async (path) => {
          const source = tabs.get(path) ?? local.get(path)
          if (source) return source
          return workspace.read(path, lease).catch(() => null)
        }),
      )
      workspace.assertCurrent(lease)
      for (const file of items) {
        if (!file) {
          skipped++
          continue
        }
        const bytes = utf8.encode(file.text).length
        if (size + bytes > byteLimit) {
          if (file.path === active.path) throw new Error('当前文件过大，无法进行内置检查。')
          skipped++
          continue
        }
        size += bytes
        sources.push({ path: file.path, text: file.text })
      }
    }
    signal.throwIfAborted()
    const note = '部分文件超过读取上限或无法载入，结果只覆盖本次快照。'
    if (skipped && !notes.includes(note)) notes.push(note)
  }
  const initial =
    scope === 'file'
      ? paths.filter((path) => path === active.path || /config\.json$|\.d\.[mc]?ts$/i.test(path))
      : paths
  await load(initial)
  return { sources, notes, tabs: inventory.tabs, load, available }
}
