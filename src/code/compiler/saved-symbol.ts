import type { BufferTab, CodeWorkspace } from '../workspace'
import { maySearch } from '../find/glob'
import type { ProjectSources } from './project'
import type { Symbols, SymbolSpot } from './protocol'

const changed = () => new Error('源码版本已变化，请重新载入对应文件，再查询保存版。')
const occupied = () => new Error('编辑器里有未保存的修改，已保留这份草稿。请先保存，再查询或定位。')

export async function savedAnchor(
  workspace: CodeWorkspace,
  lease: string,
  source: BufferTab,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  workspace.assertCurrent(lease)
  if (!maySearch(source.path)) throw Error('请选择项目源码，当前路径不参与类型或实现查询。')
  if (!source.base || source.base.text !== source.text) throw occupied()
  const file = await workspace.read(source.path, lease)
  signal.throwIfAborted()
  if (
    workspace.active !== source ||
    file.path !== source.path ||
    file.text !== source.text ||
    file.version !== source.base.version
  )
    throw changed()
  return file
}

export async function markSaved(
  workspace: CodeWorkspace,
  source: string,
  input: ProjectSources,
  result: Symbols,
  signal: AbortSignal,
) {
  const selected = new Set([source])
  for (const item of result.rows) {
    const saved = input.versions.get(item.path)
    if (!saved) throw changed()
    item.savedVersion = saved
    if (result.mode === 'hover' && result.hover) selected.add(item.path)
  }
  for (const name of ['tsconfig.json', 'jsconfig.json']) if (input.versions.has(name)) selected.add(name)
  const stored =
    workspace.project?.kind === 'sandbox' && selected.size > 1
      ? await workspace.searchSnapshot(input.lease)
      : undefined
  for (const path of selected) {
    signal.throwIfAborted()
    const actual = stored
      ? stored.find((file) => file.path === path)
      : await workspace.read(path, input.lease)
    if (!actual || actual.path !== path || actual.version !== input.versions.get(path)) throw changed()
  }
  signal.throwIfAborted()
  if (input.tabs.some((tab) => input.versions.has(tab.path) && tab.text !== tab.base?.text))
    result.notes.unshift('只检查已保存的版本，未包含编辑器草稿。')
}

// Opening an already-visible editor tab may otherwise skip the disk read.
// Never bind saved coordinates to another lease, a changed tab or a draft.
export async function verifySpot(
  workspace: CodeWorkspace,
  lease: string,
  spot: SymbolSpot,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  workspace.assertCurrent(lease)
  const check = () => {
    signal.throwIfAborted()
    workspace.assertCurrent(lease)
    const state = workspace.getState()
    if (state.opening || state.writing) throw changed()
    const opened = state.tabs.find((tab) => tab.path === spot.path)
    if (opened) {
      if (!opened.base || opened.base.text !== opened.text) throw occupied()
      if (opened.base.version !== spot.savedVersion) throw changed()
    }
  }
  check()
  const file = await workspace.read(spot.path, lease)
  check()
  if (file.path !== spot.path || file.version !== spot.savedVersion) throw changed()
}
