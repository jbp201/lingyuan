import type { FileSnapshot, RepositoryPath } from '../contracts'
import type { BufferTab, CodeWorkspace } from '../workspace'

const key = (path: string) => path.normalize('NFC').toLowerCase()
const dirty = (tab: BufferTab) => !tab.base || tab.base.text !== tab.text

export function checkDrafts(tabs: BufferTab[], files: RepositoryPath[]) {
  if (!files.length) return
  const targets = files.map((f) => key(f.path))
  for (const tab of tabs) {
    const name = key(tab.path)
    if (
      dirty(tab) &&
      targets.some((v) => v === name || v.startsWith(name + '/') || name.startsWith(v + '/'))
    )
      throw Error('切换涉及未保存的「' + tab.path + '」。请先保存或另存该草稿。')
  }
}

// Reload only clean open files touched by this checkout. If the user managed
// to edit during the native operation, keep their text AND its old base so a
// subsequent save must pass the normal version/conflict checks.
export async function afterCheckout(
  workspace: CodeWorkspace,
  lease: string,
  files: RepositoryPath[],
  before: BufferTab[],
) {
  const affected = new Map(files.map((f) => [key(f.path), f]))
  const refreshed = new Map<string, FileSnapshot>()
  const previous = new Map(before.map((tab) => [tab.path, tab]))
  let missed = 0,
    kept = 0
  for (const tab of before) {
    const change = affected.get(key(tab.path))
    if (!change || change.status === 'D') continue
    try {
      refreshed.set(tab.path, await workspace.read(change.path, lease))
    } catch {
      missed++
    }
  }
  workspace.assertCurrent(lease)
  const state = workspace.getState()
  const tabs = state.tabs.flatMap((tab) => {
    if (!affected.has(key(tab.path))) return [tab]
    if (previous.get(tab.path) !== tab || dirty(tab)) {
      kept++
      return [tab]
    }
    const base = refreshed.get(tab.path)
    return base ? [{ path: base.path, text: base.text, base }] : []
  })
  const active = tabs.some((tab) => tab.path === state.active) ? state.active : (tabs.at(-1)?.path ?? null)
  const notice = [
    missed ? missed + ' 个已打开文件无法重载，已关闭对应标签。' : '',
    kept ? '操作期间有编辑器内容变化，已保留原有文字。请在保存前核对。' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    update: {
      tabs,
      active,
      target: undefined,
      contextParts: state.contextParts.filter((part) => !affected.has(key(part.path))),
    },
    notice,
  }
}
