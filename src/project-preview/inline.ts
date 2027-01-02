import type { EditorSnapshot } from '../code/Editor'
import type { FileSnapshot } from '../code/contracts'
import { dirty, type BufferTab, type CodeState } from '../code/workspace'
import { threadById } from '../core/app'
import { fileAccess } from '../core/file-access'
import type { FileAccess } from '../core/types'
import type { Area } from './lines'
import { check, type Context, type Snapshot } from './source'
import { bufferStamp, type ReadingTab } from './tabs'

type Position = NonNullable<CodeState['target']>
type Mark = { stamp: number; cursor?: Position; editing: boolean }
export type EditTarget = { target?: Position }
export type Task = (
  label: string,
  work: (signal: AbortSignal) => Promise<void>,
  path?: string,
) => Promise<void>

export function accessFor(ctx: Context): FileAccess {
  const active = threadById(ctx.thread)
  if (!active || active.origin || active.workspace?.id !== ctx.project.id) return 'read'
  return fileAccess(active.workspace.access)
}
export function inBatch(state: CodeState, path: string) {
  return !!state.draftBatch?.entries.some((e) => e.next.path === path)
}
export function canEdit(ctx: Context, path: string) {
  const state = check(ctx)
  if (accessFor(ctx) === 'read') throw Error('此对话的项目文件已设为只读。草稿仍由编程台保留。')
  if (inBatch(state, path)) throw Error('该文件属于一批未保存的修改，请到编程台统一审阅。')
  return state
}
function matches(tab: BufferTab, view: Snapshot) {
  return (
    tab.path === view.path &&
    tab.text === view.doc.text &&
    dirty(tab) === view.dirty &&
    tab.base?.version === (view.dirty ? view.fileVersion : view.version)
  )
}
export function cursor(ctx: Context, path: string): Position | undefined {
  const position = ctx.work.codeSelection
  if (position?.path === path) return { path, line: position.fromLine, column: position.fromColumn }
}

/** Workspace owns every draft. Only explicitly edited tabs use CodeMirror's
 * in-memory undo/scroll snapshots. Preview-only tabs keep no editor state. */
export class EditBook {
  cache = new Map<string, EditorSnapshot>()
  private readonly places = new Map<string, Mark>()
  private readonly merges = new Map<string, { next: BufferTab; undo: () => void }>()
  private active?: { path: string; invoke: (method: 'save' | 'refresh') => void }

  mark(tab: BufferTab, position?: Position) {
    if (this.merges.get(tab.path)?.next !== tab) this.merges.delete(tab.path)
    this.cache.delete(tab.path)
    this.places.set(tab.path, { stamp: bufferStamp(tab), cursor: position, editing: true })
  }
  resume(tab: BufferTab | undefined, view: Snapshot) {
    if (!tab || !matches(tab, view)) return
    const mark = this.places.get(tab.path)
    if (mark?.stamp === bufferStamp(tab)) return mark
  }
  reading(path: string) {
    const saved = this.places.get(path)
    if (saved) saved.editing = false
  }
  forget(path: string) {
    this.cache.delete(path)
    this.merges.delete(path)
    this.places.delete(path)
  }
  merged(change: { next: BufferTab; undo: () => void }) {
    this.reset(change.next.path)
    this.merges.set(change.next.path, change)
  }
  undoMerge(tab: BufferTab) {
    const change = this.merges.get(tab.path)
    return change?.next === tab ? change.undo : undefined
  }
  reset(path: string) {
    // The outgoing editor will still cache its last state in its layout
    // cleanup. Isolate that write after an explicit discard or reload.
    this.forget(path)
    this.cache = new Map(this.cache)
  }
  prune(tabs: ReadingTab[], state: CodeState) {
    const shown = new Set(tabs.map((t) => t.path))
    for (const [name, mark] of this.places) {
      const tab = state.tabs.find((t) => t.path === name)
      if (!shown.has(name) || !tab || bufferStamp(tab) !== mark.stamp) this.forget(name)
    }
    // Evict the history, not the workspace text or last cursor. Bound even
    // the case where the user has edited several near-limit source files.
    let budget = 1_200_000,
      count = 0
    for (const [name, snapshot] of [...this.cache].reverse()) {
      const size = snapshot.state.doc.length
      if (!this.places.has(name) || count >= 4 || size > budget) this.cache.delete(name)
      else {
        budget -= size
        count++
      }
    }
  }
  clear() {
    this.places.clear()
    this.merges.clear()
    this.cache.clear()
    this.active = undefined
  }
  // Keymaps survive in EditorSnapshot. Never close over an old tab's draft,
  // permission, active thread or save dialog.
  bind(path: string, invoke: (method: 'save' | 'refresh') => void) {
    const handler = (this.active = { path, invoke })
    return () => {
      if (this.active === handler) this.active = undefined
    }
  }
  request(path: string, method: 'save' | 'refresh' = 'save') {
    if (this.active?.path === path) this.active.invoke(method)
  }
}

export type Comparison = { tab: BufferTab; saved: FileSnapshot | null; unavailable?: boolean }

/** Activating an already verified view must not replace a concurrent edit.
 * For a stale, clean workbench tab, read and check its exact replacement
 * before openFile is allowed to change the workspace. */
export async function activateEditor(
  ctx: Context,
  source: Snapshot,
  signal: AbortSignal,
  book: EditBook,
  area?: Area,
): Promise<EditTarget> {
  const { work } = ctx,
    { path } = source
  const ready = () => {
    signal.throwIfAborted()
    const state = canEdit(ctx, path)
    if (state.writing || state.running) throw Error('项目正在写入或运行，请稍后编辑。')
    return state.tabs.find((t) => t.path === path)
  }
  const existing = ready()
  const record = book.resume(existing, source)
  const reload = !existing || !matches(existing, source)
  const prior = !reload ? cursor(ctx, path) : undefined
  if (reload && (source.dirty || (existing && dirty(existing))))
    throw Error('编辑器草稿已变化，请重新查看。')
  if (reload) book.forget(path)
  await work.openFile(path, 0, 1, reload, 0, reload ? undefined : source.doc.text, (file: FileSnapshot) => {
    if (
      ready() !== existing ||
      file.path !== path ||
      file.version !== source.version ||
      file.text !== source.doc.text
    )
      throw Error('文件版本已变化，请重新读取后再编辑。')
    return true
  })
  const selected = ready()
  if (!selected || work.active !== selected || !matches(selected, source))
    throw Error('编辑目标已变化，请重新打开。')
  return {
    target: area
      ? {
          path,
          line: area.lines.from,
          column: area.column,
          length: area.to - area.from,
        }
      : record && book.cache.has(path)
        ? undefined
        : (record?.cursor ?? prior ?? { path, line: 1, column: 1 }),
  }
}
