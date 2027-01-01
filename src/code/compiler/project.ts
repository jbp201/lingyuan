import type { FileSnapshot, SourceFile } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { parentPath, utf8 } from '../files'
import { maySearch } from '../find/glob'
import { inFolder, supported, type Scope } from './protocol'

export type ProjectSources = Awaited<ReturnType<typeof projectSources>>
export type SymbolScan = {
  progress: (loaded: number, total: number) => void
  preferred?: string
  localOnly?: boolean
}

// The worker never receives a file-system bridge. It can only request an exact relative path
// from this invocation's source list. Agent checks use persisted text and ignore private drafts.
export async function projectSources(
  workspace: CodeWorkspace,
  active: SourceFile,
  signal: AbortSignal,
  scope: Scope,
  savedOnly: boolean,
  memory?: FileSnapshot[],
  symbols?: SymbolScan,
) {
  const opened = workspace.project
  if (!opened) throw new Error('请选择代码项目。')
  const { lease } = opened
  signal.throwIfAborted()
  if (!memory) await workspace.refresh()
  workspace.assertCurrent(lease)
  const inventory = workspace.getState()
  const mobile = matchMedia('(pointer: coarse)').matches
  // Symbol lookups often cover hundreds of small modules. Retain the existing
  // memory budget and raise only the file-count limit for this explicit action.
  const fileLimit = symbols ? (mobile ? 180 : 650) : mobile ? 90 : 220
  const byteLimit = mobile ? 2_500_000 : 5_000_000
  const local = new Map(memory?.map((file) => [file.path, file]))
  const tabs = new Map<string, SourceFile>()
  if (!savedOnly) for (const tab of inventory.tabs) tabs.set(tab.path, tab)
  tabs.set(active.path, active)
  const files = memory ?? inventory.files
  const sizes = new Map(files.map((file) => [file.path, file.size]))
  const allowed = (path: string) =>
    (!symbols?.localOnly || maySearch(path)) && (supported(path) || /^(?:js|ts)config\.json$/i.test(path))
  const sources: SourceFile[] = []
  const versions = new Map<string, string | null>()
  const editors = new Map(inventory.tabs.map((tab) => [tab.path, tab]))
  let incomplete = inventory.truncated
  const folder = parentPath(active.path)
  // A user-provided priority is only a sort key against the existing
  // inventory. It never becomes a path dispatched to the host.
  const preferred = symbols?.preferred
  const prioritize = (path: string) => {
    if (path === active.path) return 0
    if (/config\.json$/i.test(path)) return 1
    if (preferred && inFolder(path, preferred)) return 2
    if (tabs.has(path)) return 3
    return parentPath(path) === folder ? 4 : 5
  }
  const paths = [...new Set([active.path, ...tabs.keys(), ...files.map((file) => file.path)])]
    .filter(allowed)
    .sort((a, b) => prioritize(a) - prioritize(b))
  const available = new Set(paths)
  let size = 0
  const notes: string[] = []
  if (inventory.truncated) notes.push('当前目录树太大，可能缺少部分项目文件。')
  if (!savedOnly && inventory.tabs.some((tab) => tab.base?.text !== tab.text))
    notes.push('打开的文件按编辑器内的最新内容检查。')
  let reported = 0
  async function load(request: string[]) {
    signal.throwIfAborted()
    const candidates = request.filter((path) => available.delete(path))
    let skipped = 0
    for (let start = 0; start < candidates.length; start += 4) {
      signal.throwIfAborted()
      if (sources.length >= fileLimit || size >= byteLimit) {
        skipped += candidates.length - start
        break
      }
      const items = await Promise.all(
        candidates.slice(start, start + 4).map(async (path) => {
          const source = tabs.get(path) ?? local.get(path)
          if (source) return source
          // Even CRLF normalization and BOM removal cannot make a larger
          // file fit. Skip that read and leave room for smaller modules.
          if ((sizes.get(path) ?? 0) > 2 * (byteLimit - size) + 3) return null
          return workspace.read(path, lease).catch(() => null)
        }),
      )
      signal.throwIfAborted()
      workspace.assertCurrent(lease)
      for (const file of items) {
        if (!file || sources.length >= fileLimit) {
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
        const tab = editors.get(file.path)
        const version =
          tab && !savedOnly
            ? (tab.base?.version ?? null)
            : 'version' in file && typeof file.version === 'string'
              ? file.version
              : null
        versions.set(file.path, version)
        sources.push({ path: file.path, text: file.text })
      }
      if (symbols && (sources.length - reported >= 12 || !reported)) {
        reported = sources.length
        symbols.progress(reported, paths.length)
      }
    }
    signal.throwIfAborted()
    if (symbols && reported !== sources.length) {
      reported = sources.length
      symbols.progress(reported, paths.length)
    }
    const note = '部分文件超过读取上限或无法载入，结果只覆盖本次快照。'
    if (skipped) incomplete = true
    if (skipped && !notes.includes(note)) notes.push(note)
  }
  const targets =
    scope === 'file'
      ? paths.filter((path) => path === active.path || /config\.json$|\.d\.[mc]?ts$/i.test(path))
      : paths
  // On a bounded scan follow the active module's real import graph first.
  // Otherwise an alphabetically late dependency can disappear behind hundreds
  // of unrelated siblings or ambient declarations.
  const bounded =
    !!symbols &&
    (paths.length > fileLimit ||
      paths.reduce((n, path) => n + Math.max(sizes.get(path) ?? 0, tabs.get(path)?.text.length ?? 0), 0) >
        byteLimit)
  let resolving = bounded && !preferred
  const candidates = paths.filter(supported)
  await load(
    resolving ? paths.filter((path) => path === active.path || /config\.json$/i.test(path)) : targets,
  )
  return {
    sources,
    notes,
    tabs: inventory.tabs,
    load,
    available,
    versions,
    lease,
    get resolving() {
      return resolving
    },
    async fill() {
      if (!resolving) return
      await load(targets)
      resolving = false
    },
    candidates,
    bounded,
    total: candidates.length,
    get incomplete() {
      return incomplete
    },
  }
}
