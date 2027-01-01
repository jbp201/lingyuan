import type { CodeWorkspace } from '../workspace'
import type { FileSnapshot, ProjectFile, SourceFile } from '../contracts'
import { FILE_BYTES } from '../files'
import { pythonFile, type Request } from '../lookup/schema'
import { eligible, leaf, mainName, near, scriptName, stem, testFile } from './names'
import type { Batch, Graph, Unit, ScanMemo } from './types'

export type Session = {
  workspace: CodeWorkspace
  lease: string
  signal: AbortSignal
  check: () => void
  progress?: (n: number, available: number) => void
  memo?: ScanMemo
}
const stale = () => Error('查询时文件已变化，请刷新项目结构再试。')
const unavailable = () => Error('未能读取该项目中的源码，请核对文件名和当前目录。')
const timeLimit = () => new DOMException('项目结构查询超时。请缩小范围。', 'TimeoutError')

function analyze(worker: Worker, task: Batch, signal: AbortSignal, limit: number) {
  return new Promise<Unit[]>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      signal.removeEventListener('abort', cancel)
    }
    const fail = (e: unknown) => {
      finish()
      reject(e)
    }
    const timer = setTimeout(() => fail(timeLimit()), Math.max(1, limit))
    const cancel = () => fail(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      fail(unavailable())
    }
    worker.onmessageerror = () => fail(unavailable())
    worker.onmessage = ({ data }) => {
      if (
        !Array.isArray(data?.units) ||
        data.units.length !== task.files.length ||
        data.units.some((u: Unit, i: number) => u.path !== task.files[i].path)
      )
        return fail(unavailable())
      finish()
      resolve(data.units)
    }
    worker.postMessage(task)
  })
}

export async function scanMap(request: Request, session: Session): Promise<Graph> {
  const { workspace, lease, signal, progress } = session
  function check() {
    signal.throwIfAborted()
    session.check()
    workspace.assertCurrent(lease)
  }
  check()
  // A single exact line lookup needs neither project enumeration nor
  // another module. Non-exact basenames still go through the inventory.
  const direct =
    request.path && request.line && eligible(request.path)
      ? workspace.getState().files.find((f) => f.path === request.path)
      : undefined
  const stored = direct ? undefined : await workspace.searchSnapshot(lease)
  check()
  const state = workspace.getState()
  const memory = stored && new Map(stored.map((f) => [f.path, f]))
  const all = direct ? [direct] : (stored ?? state.files).filter((f) => eligible(f.path))
  const { path, line, symbol } = request
  let anchor = (path && all.find((f) => f.path === path)?.path) || undefined
  if (path && !anchor) {
    const choices = all.filter((f) => leaf(f.path) === path)
    if (!choices.length) throw unavailable()
    if (choices.length === 1) anchor = choices[0].path
  }
  const scopeOnly = line !== undefined && !!anchor
  const files = scopeOnly
    ? all.filter((f) => f.path === anchor)
    : all.filter((f) => !anchor || pythonFile(f.path) === pythonFile(anchor))
  if (!files.length) throw Error('当前项目没有可读取的已保存 JS/TS 或 Python 源码。')
  const mobile = typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches
  const fileLimit = mobile ? 84 : 200
  const byteLimit = mobile ? 2097152 : 3670016
  const hints = files.map((item) => {
    const name = item.path
    let score = mainName(name) ? 48 : 0
    if (anchor) {
      if (stem(name) === stem(anchor) && testFile(name) !== testFile(anchor)) score += 180
      score += near(name, anchor) * 8
    }
    if (path && leaf(name) === path) score += 500
    if (symbol && (scriptName(name) === symbol || leaf(name) === symbol)) score += 220
    if (symbol && name.toLowerCase().includes(symbol.toLowerCase())) score += 80
    return { item, score }
  })
  hints.sort((a, b) => b.score - a.score || a.item.path.localeCompare(b.item.path))
  const byPath = new Map(files.map((f) => [f.path, f]))
  if (anchor && byPath.get(anchor)!.size > FILE_BYTES) throw Error('当前文件过大，不能核对结构。')
  const versions = new Map<string, string>()
  const units = new Map<string, Unit>()
  // The worker sees only approved source text and an inventory of eligible
  // relative paths. It cannot request files or execute their imports.
  const started = performance.now()
  const memo = scopeOnly ? undefined : session.memo
  const names = memo ? [...byPath.keys()].sort().join('\n') : ''
  const cached = memo?.names === names ? memo?.graph : undefined
  let worker: Worker | undefined
  let bytes = 0,
    attempts = 0,
    first = true
  const used = new Set<string>()
  const remaining = () => 16_000 - (performance.now() - started)
  async function load(items: ProjectFile[]) {
    for (let i = 0; i < items.length && attempts < fileLimit && remaining() > 0; i += 8) {
      check()
      const selected: ProjectFile[] = []
      let reserved = bytes
      for (const item of items.slice(i, i + 8)) {
        if (used.has(item.path) || attempts >= fileLimit) continue
        used.add(item.path)
        const limit = item.path === anchor ? FILE_BYTES : 512 * 1024
        if (item.size > limit || reserved + item.size > byteLimit) continue
        attempts++
        selected.push(item)
        reserved += item.size
      }
      const batch: SourceFile[] = []
      for (let j = 0; j < selected.length; j += 4) {
        check()
        const reads = await Promise.all(
          selected
            .slice(j, j + 4)
            .map(({ path }) =>
              memory ? memory.get(path) : workspace.read(path, lease).catch(() => undefined),
            ),
        )
        check()
        for (const [n, file] of reads.entries()) {
          if (
            !file ||
            file.path !== selected[j + n].path ||
            file.size > byteLimit - bytes ||
            file.size > (file.path === anchor ? FILE_BYTES : 512 * 1024)
          )
            continue
          bytes += file.size
          versions.set(file.path, file.version)
          const earlier = cached?.units.get(file.path)
          if (
            earlier &&
            (!earlier.limited || memo?.term === symbol) &&
            cached?.versions.get(file.path) === file.version
          ) {
            units.set(file.path, earlier)
            continue
          }
          batch.push({ path: file.path, text: file.text })
        }
      }
      if (!batch.length) continue
      worker ??= new Worker(new URL('./scan.worker.ts', import.meta.url), {
        type: 'module',
        name: 'Lingyuan structure',
      })
      const found = await analyze(
        worker,
        { inventory: first ? [...byPath.keys()] : undefined, files: batch, line, term: symbol },
        signal,
        remaining(),
      )
      first = false
      check()
      for (const item of found) units.set(item.path, item)
      progress?.(units.size, files.length)
    }
  }
  try {
    if (anchor) {
      await load([byPath.get(anchor)!])
      const center = units.get(anchor)
      if (!center) throw unavailable()
      if (!scopeOnly) {
        const edges = center.edges.flatMap((link) => byPath.get(link.to) ?? [])
        // Reserve a slice for reverse users and tests on very wide modules.
        await load(edges.slice(0, Math.floor(fileLimit / 2)))
      }
    }
    if (!scopeOnly) await load(hints.map((h) => h.item))
    check()
    if (!units.size) throw unavailable()
    const graph: Graph = {
      units: new Map([...versions.keys()].map((path) => [path, units.get(path)!])),
      versions,
      total: files.length,
      scopeOnly,
      partial:
        (!scopeOnly && state.truncated) ||
        units.size < files.length ||
        [...units.values()].some((u) => u.limited || u.broken),
      drafts: workspace
        .getState()
        .tabs.some((t) => units.has(t.path) && (!t.base || t.base.text !== t.text)),
    }
    if (memo) {
      memo.names = names
      memo.term = symbol
      memo.graph = graph
    }
    return graph
  } finally {
    worker?.terminate()
  }
}

export async function verify(graph: Graph, paths: Iterable<string>, session: Session) {
  const { workspace, lease, signal, check } = session
  const wanted = new Set(paths)
  const files = new Map<string, FileSnapshot>()
  const guard = () => {
    signal.throwIfAborted()
    check()
    workspace.assertCurrent(lease)
  }
  guard()
  const stored =
    wanted.size > 1 && workspace.project?.kind === 'sandbox'
      ? await workspace.searchSnapshot(lease)
      : undefined
  for (const path of wanted) {
    guard()
    if (!graph.units.has(path) || !graph.versions.has(path)) throw stale()
    const file = stored
      ? stored.find((f) => f.path === path)
      : await workspace.read(path, lease).catch(() => null)
    guard()
    if (!file || file.path !== path || file.version !== graph.versions.get(path)) throw stale()
    files.set(path, file)
  }
  guard()
  return files
}
