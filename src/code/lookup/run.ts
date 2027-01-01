import type { CodeWorkspace } from '../workspace'
import type { FileSnapshot } from '../contracts'
import type { ScanMemo } from '../map/types'
import { CompilerSession } from '../compiler/client'
import { followImports, savedInsight, supported, type Findings, type Symbols } from '../compiler/protocol'
import { pathOf, pythonFile, type Request } from './schema'
import { report, type Snapshot } from './report'

export type Session = {
  workspace: CodeWorkspace
  lease: string
  project: string
  signal: AbortSignal
  outputChars?: number
  memo?: ScanMemo
  check: () => void
}

const changed = () => Error('查询时文件已变化，请重新查询已保存的版本。')
async function anchor(
  path: string | undefined,
  { workspace, lease, check }: Session,
  stored?: FileSnapshot[],
): Promise<FileSnapshot> {
  check()
  // Prefer a normal module to an ambient declaration. Do not let one
  // unreadable first file prevent a bounded project search.
  const ambient = (name: string) => Number(/\.d\.[cm]?ts$/i.test(name))
  const paths = path
    ? [path]
    : (stored ?? workspace.getState().files)
        .map((row) => row.path)
        .filter(supported)
        .sort((a, b) => ambient(a) - ambient(b))
        .slice(0, 12)
  if (!paths.length) throw Error('当前项目没有可供查询的已保存 JS/TS 文件。')
  for (const name of paths) {
    try {
      if (pathOf(name) !== name) continue
    } catch {
      continue
    }
    const file = stored
      ? stored.find((f) => f.path === name)
      : await workspace.read(name, lease).catch(() => null)
    check()
    if (file?.path === name) return file
  }
  throw Error('未能读取该项目中的已保存文件。请用 list_files 核对相对路径。')
}

async function inspect(
  query: Request & { action: Exclude<Request['action'], 'map'> },
  session: Session,
  file: FileSnapshot,
  compiler: CompilerSession,
) {
  const { workspace, signal, check } = session
  const { action, symbol, line, column } = query
  if (action === 'symbols' && !symbol) {
    const input: Snapshot = {
      sources: [file],
      versions: new Map([[file.path, file.version]]),
      total: 1,
      incomplete: false,
    }
    return { input, finding: await compiler.outline(file, signal) }
  }
  const input = await workspace.inspectionSources(
    file,
    signal,
    followImports(action) ? 'file' : 'project',
    true,
    action === 'diagnostics' ? undefined : { progress: check, localOnly: savedInsight(action) },
  )
  check()
  if (input.versions.get(file.path) !== file.version) throw changed()
  const finding =
    action === 'diagnostics'
      ? await compiler.check(input, file.path, 'project', signal)
      : await compiler.symbols(
          input,
          file.path,
          action === 'symbols'
            ? { mode: 'project', search: symbol! }
            : { mode: action, lookup: { symbol, line, column } },
          signal,
        )
  return { input, finding }
}

type Analysis = { input: Snapshot; finding: Findings | Symbols; proof?: Map<string, string[]> }
async function deliver(
  request: Request,
  { workspace, lease, project, check, outputChars }: Session,
  { input, finding, proof }: Analysis,
  anchorPath?: string,
) {
  const dirty = workspace
    .getState()
    .tabs.some((tab) => input.versions.has(tab.path) && workspace.isDirty(tab.path))
  const { result, versions } = report(request, project, input, finding, dirty, outputChars)
  // No edit authorization is created. Recheck the anchor and each
  // displayed path, plus explicit Python re-exports used for this page.
  const selected = new Set(versions.keys())
  if (anchorPath) selected.add(anchorPath)
  if (savedInsight(request.action)) {
    // A short reply can omit one or more source declarations. Still
    // recheck the hover's underlying locations and root compiler options.
    if ('hover' in finding && finding.hover) for (const hit of finding.rows) selected.add(hit.path)
    for (const name of ['tsconfig.json', 'jsconfig.json']) if (input.versions.has(name)) selected.add(name)
  }
  if (proof) {
    for (const path of [...selected]) {
      for (const dependency of proof.get(path) ?? []) selected.add(dependency)
    }
  }
  // A sandbox stores the project as one local record. Re-open it once
  // instead of decoding every module for each hop in an import chain.
  const saved =
    (proof || savedInsight(request.action)) && selected.size > 1 && workspace.project?.kind === 'sandbox'
      ? await workspace.searchSnapshot(lease)
      : undefined
  const memory = saved && new Map(saved.map((file) => [file.path, file]))
  for (const path of selected) {
    check()
    const version = input.versions.get(path)
    if (!version) throw changed()
    const live = memory ? memory.get(path) : await workspace.read(path, lease).catch(() => null)
    if (live?.version !== version || live.path !== path) throw changed()
  }
  check()
  return result
}

export async function runLookup(request: Request, session: Session) {
  const { workspace, lease, check } = session
  check()
  if (request.action === 'map') {
    const { mapReply } = await import('../map/reply')
    check()
    return mapReply(request, session)
  }
  const stored = request.path ? undefined : await workspace.searchSnapshot(lease)
  check()
  const files = stored ?? workspace.getState().files
  const hasPython = !request.path && files.some((item) => pythonFile(item.path))
  if (request.path ? pythonFile(request.path) : hasPython && !files.some((item) => supported(item.path))) {
    if (request.action === 'diagnostics')
      throw Error('当前项目没有已保存的 JS/TS 文件。Python 仅支持静态定位，不做类型诊断。')
    const { pythonLookup } = await import('./python/run')
    check()
    const analysis = await pythonLookup(request, session, stored)
    check()
    return deliver(request, session, analysis, request.path)
  }
  const file = await anchor(request.path, session, stored)
  check()
  const compiler = new CompilerSession()
  try {
    const { input, finding } = await inspect(
      { ...request, action: request.action },
      session,
      file,
      compiler,
    )
    check()
    if (hasPython && request.action === 'symbols')
      finding.notes.unshift('本次查 JS/TS。查 Python 项目声明请带任一 .py 文件的 path。')
    return await deliver(request, session, { input, finding }, file.path)
  } finally {
    compiler.dispose()
  }
}
