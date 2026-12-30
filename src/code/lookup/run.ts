import type { CodeWorkspace } from '../workspace'
import type { FileSnapshot } from '../contracts'
import { CompilerSession } from '../compiler/client'
import { supported } from '../compiler/protocol'
import { pathOf, type Request } from './schema'
import { report, type Snapshot } from './report'

type Session = {
  workspace: CodeWorkspace
  lease: string
  project: string
  signal: AbortSignal
  check: () => void
}

const changed = () => Error('查询时文件已变化，请重新查询已保存的版本。')
async function anchor(
  path: string | undefined,
  { workspace, lease, check }: Session,
): Promise<FileSnapshot> {
  const stored = path ? undefined : await workspace.searchSnapshot(lease)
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

async function inspect(query: Request, session: Session, file: FileSnapshot, compiler: CompilerSession) {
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
    action === 'definition' ? 'file' : 'project',
    true,
    action === 'diagnostics' ? undefined : { progress: check },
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

export async function runLookup(request: Request, session: Session) {
  const { workspace, lease, project, check } = session
  check()
  const file = await anchor(request.path, session)
  check()
  const compiler = new CompilerSession()
  try {
    const { input, finding } = await inspect(request, session, file, compiler)
    check()
    const dirty = workspace
      .getState()
      .tabs.some((tab) => input.versions.has(tab.path) && workspace.isDirty(tab.path))
    const { result, versions } = report(request, project, input, finding, dirty)
    // Do not register any read with edit_files. A subsequent edit still needs
    // its own read_file and the ordinary write review. Recheck the anchor and
    // each returned path, never implying this is a transaction across the tree.
    versions.set(file.path, file.version)
    for (const [path, version] of versions) {
      check()
      const live = await workspace.read(path, lease).catch(() => null)
      if (live?.version !== version || live.path !== path) throw changed()
    }
    check()
    return result
  } finally {
    compiler.dispose()
  }
}
