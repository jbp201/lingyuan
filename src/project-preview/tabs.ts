import type { EditorView } from '@codemirror/view'
import type { BufferTab, CodeState } from '../code/workspace'
import type { Area, Span } from './lines'
import type { Snapshot } from './source'

export type Mark = { area: Area; exact: boolean; kind: 'range' | 'cursor' | 'hit' | 'selection' }

/** Coordinates and preferences only. Inactive views must not retain a
 * source snapshot, a search result closure, an editor state or a DOM node. */
export type ReadingPlace = {
  raw?: { from: number; to: number; scroll: ReturnType<EditorView['scrollSnapshot']> }
  article?: { line: number; index: number; offset: number; top: number }
  state?: {
    reading: boolean
    wrap?: boolean
    page: number
    picked?: Mark
    focus?: Span
    anchor?: number
    near: number
    term: string
    exact: boolean
    finding: boolean
    hit?: number
  }
}
type Stamp = string | number | symbol
export type ReadingTab = { path: string; stamp: Stamp; visited: number; place: ReadingPlace }
export const tabLimit = 12

// Editor buffers are immutable. A new object invalidates the cursor even
// when an edit has exactly the same length and the old saved revision.
const drafts = new WeakMap<BufferTab, number>()
let draftId = 0
export function bufferStamp(tab: BufferTab) {
  let id = drafts.get(tab)
  if (!id) {
    id = ++draftId
    drafts.set(tab, id)
  }
  return id
}
function stamp(view: Snapshot, state: CodeState): Stamp {
  if (!view.dirty) return view.version || Symbol()
  const tab = state.tabs.find((item) => item.path === view.path)
  if (!tab || tab.text !== view.doc.text || tab.base?.version !== view.fileVersion)
    throw Error('编辑器草稿已经变化，请重新选择。')
  return bufferStamp(tab)
}
export const byUse = (tabs: readonly ReadingTab[]) => [...tabs].sort((a, b) => b.visited - a.visited)

export function opened(
  tabs: readonly ReadingTab[],
  view: Snapshot,
  state: CodeState,
  visited: number,
  explicit: boolean,
) {
  const { path } = view
  const prior = tabs.find((item) => item.path === path)
  const version = stamp(view, state)
  const changed = !!prior && prior.stamp !== version
  const place = prior && !changed && !explicit ? prior.place : {}
  const tab: ReadingTab = { path, stamp: version, visited, place }
  const remove = !prior && tabs.length >= tabLimit ? byUse(tabs).at(-1) : undefined
  const next = prior ? tabs.map((t) => (t === prior ? tab : t)) : [...tabs.filter((t) => t !== remove), tab]
  return { tabs: next, changed, place, removed: remove?.path }
}

/** Pin the active and most recently used names, preserving their original
 * left-to-right order. Switching back and forth never chases a moving tab. */
export function visibleTabs(tabs: readonly ReadingTab[], count: number) {
  const visible = new Set(byUse(tabs).slice(0, count))
  return tabs.filter((t) => visible.has(t))
}
export function shortName(path: string, tabs: readonly ReadingTab[]) {
  const parts = path.split('/')
  const others = tabs.filter((t) => t.path !== path)
  for (let size = 1; size <= parts.length; size++) {
    const tail = parts.slice(-size).join('/')
    if (!others.some((t) => t.path === tail || t.path.endsWith('/' + tail))) return tail
  }
  return './' + path
}
