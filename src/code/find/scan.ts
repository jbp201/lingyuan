import type { FileSnapshot } from '../contracts'
import { FILE_BYTES, relativeName, utf8 } from '../files'
import { dirty, type BufferTab, type CodeWorkspace } from '../workspace'
import {
  fileFilter,
  indexText,
  literalPattern,
  positions,
  type MatchIndex,
  type Position,
  type SearchSpec,
} from './text'

const SCAN_BYTES = 16 * 1024 * 1024
const SCAN_FILES = 1500
const CACHE_BYTES = 6 * 1024 * 1024
export const PAGE_SIZE = 50

type Candidate = { path: string; size: number; tab?: BufferTab }
export type MatchFile = MatchIndex & {
  path: string
  tab?: BufferTab
  version: string | null
  start: number
  origin: '新草稿' | '草稿' | '沙盒' | '项目'
}
export type Hit = Position & { file: MatchFile; number: number }
export type SearchResult = {
  groups: MatchFile[]
  total: number
  scanned: number
  unreadable: number
  examples: string[]
  next: number
}
export type Progress = { tried: number; total: number; found: number }

export function changed(file: MatchFile, tab: BufferTab | undefined) {
  if (!tab) return !!file.tab && dirty(file.tab)
  if ((tab.base?.version ?? null) !== file.version) return true
  return file.tab ? file.tab.text !== tab.text : dirty(tab)
}
export function outdated(path: string) {
  return Error('「' + path + '」的内容或版本已变更。请重新查找，再核对要替换的位置。')
}

// Search only the inventory for this project lease. Each hit is identified
// by its file version and ordinal in the *same* literal matcher. Text for
// nonmatching disk files is discarded immediately.
export class SearchSession {
  readonly lease: string
  readonly spec: SearchSpec
  readonly list: Candidate[] = []
  readonly truncated: boolean
  private readonly memory?: Map<string, FileSnapshot>
  private readonly cached = new Map<MatchFile, string>()
  private cacheBytes = 0
  private latest?: { file: MatchFile; text: string }
  oversized = 0
  unsupported = 0

  private constructor(
    readonly workspace: CodeWorkspace,
    lease: string,
    spec: SearchSpec,
    memory?: FileSnapshot[],
  ) {
    this.lease = lease
    this.spec = { ...spec }
    this.memory = memory && new Map(memory.map((file) => [file.path, file]))
    const inventory = workspace.getState()
    this.truncated = !memory && inventory.truncated
    const accepts = fileFilter(spec)
    const tabs = new Map(inventory.tabs.map((tab) => [tab.path, tab]))
    const visited = new Set<string>()
    const add = (path: string, size: number) => {
      if (visited.has(path) || !accepts(path)) return
      visited.add(path)
      try {
        if (relativeName(path) !== path) throw Error()
      } catch {
        this.unsupported++
        return
      }
      // A clean editor may be older than a recent change on disk. Only
      // actual drafts supersede the current file in this search.
      const open = tabs.get(path)
      const tab = open && dirty(open) ? open : undefined
      const bytes = tab ? utf8.encode(tab.text).length : size
      if (bytes > FILE_BYTES) {
        this.oversized++
        return
      }
      this.list.push({ path, size: bytes, tab })
    }
    for (const tab of inventory.tabs.filter(dirty)) add(tab.path, 0)
    for (const file of memory ?? inventory.files) add(file.path, file.size)
    for (const tab of inventory.tabs) add(tab.path, 0)
  }

  static async begin(workspace: CodeWorkspace, spec: SearchSpec, signal: AbortSignal) {
    literalPattern(spec)
    fileFilter(spec)
    const lease = workspace.project?.lease
    if (!lease) throw Error('请先选择项目。')
    const memory = await workspace.searchSnapshot(lease)
    signal.throwIfAborted()
    workspace.assertCurrent(lease)
    return new SearchSession(workspace, lease, spec, memory)
  }

  check(signal: AbortSignal) {
    signal.throwIfAborted()
    this.workspace.assertCurrent(this.lease)
  }

  private async load(path: string, signal: AbortSignal) {
    this.check(signal)
    const snapshot = this.memory ? this.memory.get(path) : await this.workspace.read(path, this.lease)
    this.check(signal)
    if (!snapshot || snapshot.path !== path) throw outdated(path)
    return snapshot
  }

  private async read(item: Candidate, signal: AbortSignal) {
    const tab = item.tab
    if (tab) return { text: tab.text, version: tab.base?.version ?? null }
    return this.load(item.path, signal)
  }

  async scan(signal: AbortSignal, progress: (value: Progress) => void, previous?: SearchResult) {
    const out: SearchResult = previous
      ? { ...previous, groups: [...previous.groups], examples: [...previous.examples] }
      : { groups: [], total: 0, scanned: 0, unreadable: 0, examples: [], next: 0 }
    const end = Math.min(this.list.length, out.next + SCAN_FILES)
    const pattern = literalPattern(this.spec)
    let budget = SCAN_BYTES
    let update = 0
    let yielded = performance.now()
    const notify = () => progress({ tried: out.next, total: this.list.length, found: out.total })
    while (out.next < end && this.list[out.next].size <= budget) {
      this.check(signal)
      const page: Candidate[] = []
      let weight = 0
      while (page.length < 4 && out.next < end) {
        const file = this.list[out.next]
        if (file.size > budget || (page.length && weight + file.size > 1024 * 1024)) break
        budget -= file.size
        weight += file.size
        page.push(file)
        out.next++
      }
      const contents = await Promise.all(page.map((file) => this.read(file, signal).catch(() => null)))
      this.check(signal)
      for (const [i, item] of page.entries()) {
        const source = contents[i]
        if (!source) {
          out.unreadable++
          if (out.examples.length < 3) out.examples.push(item.path)
          continue
        }
        out.scanned++
        const index = indexText(source.text, pattern)
        if (!index.count) continue
        const group: MatchFile = {
          ...index,
          path: item.path,
          tab: item.tab,
          version: source.version,
          start: out.total,
          origin: item.tab ? (!item.tab.base ? '新草稿' : '草稿') : this.memory ? '沙盒' : '项目',
        }
        out.total += group.count
        out.groups.push(group)
        if (!item.tab && !this.memory && this.cacheBytes < CACHE_BYTES) {
          const size = utf8.encode(source.text).length
          if (this.cacheBytes + size <= CACHE_BYTES) {
            this.cached.set(group, source.text)
            this.cacheBytes += size
          }
        }
      }
      const now = performance.now()
      if (now - update > 100) {
        notify()
        update = now
      }
      if (now - yielded > 30) {
        await new Promise<void>((done) => setTimeout(done, 0))
        yielded = performance.now()
      }
    }
    this.check(signal)
    return out
  }

  async text(file: MatchFile, signal: AbortSignal) {
    this.check(signal)
    if (file.tab) return file.tab.text
    if (this.latest?.file === file) return this.latest.text
    const cached = this.cached.get(file)
    if (cached !== undefined) return cached
    const current = await this.load(file.path, signal).catch(() => {
      this.check(signal)
      throw outdated(file.path)
    })
    if (file.version !== current.version) throw outdated(file.path)
    this.latest = { file, text: current.text }
    return current.text
  }

  async page(result: SearchResult, first: number, signal: AbortSignal, length = PAGE_SIZE) {
    const rows: Hit[] = []
    const pattern = literalPattern(this.spec)
    const end = first + length
    for (const file of result.groups) {
      if (file.start >= end) break
      if (file.start + file.count <= first) continue
      const offset = Math.max(0, first - file.start)
      const text = await this.text(file, signal)
      this.check(signal)
      for (const hit of positions(text, file, pattern, offset, end - file.start - offset)) {
        rows.push({ ...hit, file, number: file.start + hit.ordinal })
      }
    }
    return rows
  }
}
