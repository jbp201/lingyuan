import type { WorkspaceProject } from '../code/contracts'
import type { CodeState, CodeWorkspace } from '../code/workspace'
import { validateText } from '../code/files'
import { MAX_CONTEXT_CHARS } from '../code/context-parts'
import { scope, threadById, ui, useStoreStatus } from '../core/app'
import { useCode } from '../core/workspace'
import { allowedPath, fileChoices, type FileChoice, type ProjectQuote } from '../materials/mentions/project'
import { snapshotText } from '../materials/text'
import { lineMap, numbered, type Area, type LineMap } from './lines'
import type { Item, Listing } from './directory'

export type Context = { owner: string; thread: string; work: CodeWorkspace; project: WorkspaceProject }
export type Snapshot = {
  path: string
  source: string
  dirty: boolean
  doc: LineMap
  version?: string
  modified: number
  bytes?: number
  written?: number
  fileVersion?: string
  size: number
  editorDiff: boolean
}
export function sameThread(owner: string, id: string, folder: string) {
  const active = threadById(id)
  const screen = ui()
  return !!(
    useStoreStatus.getState().ready &&
    scope() === owner &&
    screen.page === 'thread' &&
    screen.thread === id &&
    active &&
    !active.origin &&
    active.workspace?.id === folder
  )
}
function unavailable() {
  return Error('当前项目、对话或账号已切换，请重新打开文件。')
}
export function check(ctx: Context) {
  const { project, work, owner, thread } = ctx
  const live = useCode.getState()
  if (
    !sameThread(owner, thread, project.id) ||
    live.owner !== owner ||
    live.workspace !== work ||
    work.getState().opening ||
    work.assertCurrent(project.lease).id !== project.id
  )
    throw unavailable()
  return work.getState()
}
export function exact(ctx: Context, choice: FileChoice) {
  const state = check(ctx)
  if (
    choice.projectId !== ctx.project.id ||
    choice.lease !== ctx.project.lease ||
    choice.tabOnly ||
    choice.kind === 'selection'
  )
    throw unavailable()
  const fresh = fileChoices(state, ctx.project).find((v) => v.file?.path === choice.path)?.file
  if (!fresh || fresh.kind !== choice.kind) throw Error('文件或草稿状态已变化，请刷新后重新选取。')
  return fresh
}
const findTab = (state: CodeState, path: string) => state.tabs.find((tab) => tab.path === path)
const stale = () => new Error('此文件已变化，请重新读取并核对内容。')

export async function acquire(ctx: Context, entry: Item, signal: AbortSignal): Promise<Snapshot> {
  signal.throwIfAborted()
  const choice = exact(ctx, entry.choice)
  const path = choice.path
  if (choice.kind === 'document' || !allowedPath(path)) throw Error('请选择本项目中的文本文件。')
  const draft = choice.kind === 'draft'
  const disk = draft ? undefined : await ctx.work.read(path, ctx.project.lease)
  signal.throwIfAborted()
  exact(ctx, choice)
  const tab = findTab(check(ctx), path)
  const current = draft ? tab : disk
  if (!current || current.path !== path) throw stale()
  const size = validateText(current.text)
  const doc = lineMap(current.text)
  return {
    path,
    doc,
    size,
    dirty: draft,
    version: disk?.version,
    fileVersion: tab?.base?.version,
    source: entry.source.label,
    modified: entry.source.time,
    bytes: choice.size,
    written: entry.written?.at,
    editorDiff: !!(disk && tab && tab.text !== disk.text),
  }
}

/** Presence, metadata and editor state can change while the reader is
 * open. Keep the selection on the displayed version until an explicit reload. */
export function moved(view: Snapshot, tree: Listing, state: CodeState) {
  const entry = tree.files.get(view.path)
  if (!entry || entry.choice.kind !== (view.dirty ? 'draft' : 'saved')) return true
  const tab = findTab(state, view.path)
  if (view.dirty) return !tab || tab.text !== view.doc.text || tab.base?.version !== view.fileVersion
  return (
    entry.source.time !== view.modified ||
    entry.choice.size !== view.bytes ||
    entry.written?.at !== view.written
  )
}

export async function verifySnapshot(
  ctx: Context,
  choice: FileChoice,
  view: Snapshot,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  if (choice.path !== view.path || choice.kind !== (view.dirty ? 'draft' : 'saved')) throw stale()
  exact(ctx, choice)
  if (view.dirty) {
    const current = findTab(ctx.work.getState(), view.path)
    if (!current || current.text !== view.doc.text || current.base?.version !== view.fileVersion)
      throw stale()
  } else {
    const fresh = await ctx.work.read(view.path, ctx.project.lease)
    signal.throwIfAborted()
    exact(ctx, choice)
    if (fresh.path !== view.path || fresh.version !== view.version || fresh.text !== view.doc.text)
      throw stale()
  }
}

export type Chosen = { area: Area; exact: boolean }
export function excerpt(
  view: Snapshot,
  picked: Chosen,
  projectId: string,
  verify: () => Promise<void>,
): ProjectQuote {
  const { path, doc, source, dirty } = view
  const label =
    path.length > 128
      ? path.slice(0, 38).replace(/[\uD800-\uDBFF]$/u, '') +
        '…' +
        path.slice(-85).replace(/^[\uDC00-\uDFFF]/u, '')
      : path
  function capture(area: Area, selected: boolean) {
    const whole = !selected && area.lines.from === 1 && area.lines.to === doc.count
    const text = whole ? doc.text : doc.text.slice(area.from, area.to)
    if (!text.trim()) throw Error('选取的内容为空，请选择有文字的区域。')
    if (text.length > MAX_CONTEXT_CHARS)
      throw Error('一次最多引用 24,000 字符。请缩小行号范围或直接选择文字。')
    const lines = numbered(area.lines)
    const tag = whole ? '全文' : selected ? lines + ' 选段' : lines
    const name = label + ' · ' + tag + ' · ' + source
    const file = snapshotText({ kind: 'file', id: 'project-text', name, text, excerpt: !whole, size: 0 })
    return { ...file, reuse: false, source: selected ? tag + ' @ ' + area.from + '-' + area.to : tag }
  }
  const region = doc.range(picked.area.lines.from, picked.area.lines.to)
  const exact = picked.exact && (region.from !== picked.area.from || region.to !== picked.area.to)
  const file = capture(exact ? picked.area : region, exact)
  const note = [
    dirty ? '取自尚未保存的编辑器草稿。' : '',
    exact ? '仅含选中文字，调整行号后会按整行取用。' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    path,
    source,
    projectId,
    lines: doc.count,
    first: picked.area.lines,
    file,
    note,
    verify,
    portion: (from, to) => capture(doc.range(from, to), false),
  }
}
