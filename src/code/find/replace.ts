import type { DraftFile, TextEdit } from '../draft-edits'
import { BATCH_BYTES, FILE_BYTES, MAX_EDITS, validateText } from '../files'
import type { CodeWorkspace } from '../workspace'
import { changed, outdated, type Hit, type MatchFile, type SearchResult, type SearchSession } from './scan'
import { literalPattern, positions } from './text'

// For a whole file keep only the exceptions. Page changes never materialize
// a Set containing every hit in a large minified source.
type Pick = { all: boolean; exceptions: Set<number> }
export type Selection = ReadonlyMap<MatchFile, Pick>
export const chosen = (pick: Pick | undefined, ordinal: number) =>
  !!pick && pick.all !== pick.exceptions.has(ordinal)
export const count = (file: MatchFile, pick?: Pick) =>
  !pick ? 0 : pick.all ? file.count - pick.exceptions.size : pick.exceptions.size
export function selectedTotal(selection: Selection) {
  let total = 0
  for (const [file, pick] of selection) total += count(file, pick)
  return total
}
export function selectFiles(selection: Selection, files: MatchFile[], value: boolean): Selection {
  const next = new Map(selection)
  for (const file of files) {
    if (value) next.set(file, { all: true, exceptions: new Set() })
    else next.delete(file)
  }
  return next
}

export function selectHits(selection: Selection, hits: Hit[], value: boolean): Selection {
  const next = new Map(selection)
  const touched = new Set<MatchFile>()
  for (const { file, ordinal } of hits) {
    if (ordinal < 0 || ordinal >= file.count) throw outdated(file.path)
    if (!touched.has(file)) {
      const prior = selection.get(file)
      next.set(file, { all: prior?.all ?? false, exceptions: new Set(prior?.exceptions) })
      touched.add(file)
    }
    const pick = next.get(file)!
    if (value !== pick.all) pick.exceptions.add(ordinal)
    else pick.exceptions.delete(ordinal)
  }
  for (const file of touched) {
    const n = count(file, next.get(file))
    if (!n) next.delete(file)
    else if (n === file.count) next.set(file, { all: true, exceptions: new Set() })
  }
  return next
}

export type Replacement = {
  change: DraftFile
  file: MatchFile
  line: number
  column: number
}
export type Preview = {
  session: SearchSession
  changes: Replacement[]
  hits: number
  skipped: number
  value: string
  title: string
}
const long = () => Error('替换后的文件超过 2 MiB，请缩短替换文字或减少所选位置。')

function replaceIn(
  file: MatchFile,
  before: string,
  pattern: RegExp,
  pick: Pick,
  value: string,
): Replacement | undefined {
  const edits: TextEdit[] = []
  const compact = count(file, pick) > 4096
  let ordinal = 0
  let first = -1
  let replaced = 0
  let from = -1
  let to = 0
  let size = 0
  let pieces: string[] = []
  const flush = () => {
    if (from < 0) return
    edits.push({ from, to, insert: pieces.join(''), offset: 0, length: 0 })
    pieces = []
  }

  pattern.lastIndex = 0
  for (let found = pattern.exec(before); found; found = pattern.exec(before)) {
    const id = ordinal++
    if (!chosen(pick, id) || found[0] === value) continue
    if (first < 0) first = id
    replaced++
    size += found.index - to + value.length
    if (size > FILE_BYTES) throw long()
    // Preserve exact offsets normally. For dense files group nearby edits in
    // bounded spans, copying the intervening unselected text verbatim.
    if (from >= 0 && compact && found.index - from < 1024) {
      pieces.push(before.slice(to, found.index))
    } else {
      flush()
      from = found.index
    }
    pieces.push(value)
    to = pattern.lastIndex
  }
  if (ordinal !== file.count) throw outdated(file.path)
  if (!replaced) return
  if (size + before.length - to > FILE_BYTES) throw long()
  flush()
  const chunks: string[] = []
  let cursor = 0
  for (const edit of edits) {
    chunks.push(before.slice(cursor, edit.from), edit.insert)
    cursor = edit.to
  }
  chunks.push(before.slice(cursor))
  const text = chunks.join('')
  const { line, column } = positions(before, file, pattern, first, 1)[0]
  return { file, change: { path: file.path, before, text, edits, occurrences: replaced }, line, column }
}

export function ensureTab(workspace: CodeWorkspace, file: MatchFile) {
  const tab = workspace.getState().tabs.find((t) => t.path === file.path)
  if (changed(file, tab)) throw outdated(file.path)
}
function label(text: string) {
  const value = text.trim() ? text : '空白 ' + text.length + ' 字符'
  return (
    '「' + (value.length > 26 ? value.slice(0, 25).replace(/[\uD800-\uDBFF]$/, '') + '…' : value) + '」'
  )
}

export async function prepareReplacement(
  session: SearchSession,
  result: SearchResult,
  selection: Selection,
  value: string,
  signal: AbortSignal,
): Promise<Preview> {
  session.check(signal)
  if (!selection.size) throw Error('请先选择要替换的位置。')
  if (selection.size > MAX_EDITS) throw Error('一次最多修改 30 个文件，请分批选择。')
  if (/[\r\n\0\p{Cs}]/u.test(value)) throw Error('请使用单行替换文字。留空将删除选中的文字。')
  validateText(value)
  const pattern = literalPattern(session.spec)
  const changes: Replacement[] = []
  let hits = 0
  let bytes = 0
  let files = 0
  const paths = new Set<string>()
  for (const file of result.groups) {
    const pick = selection.get(file)
    if (!pick) continue
    const key = file.path.toLowerCase()
    if (paths.has(key)) throw Error('选中的文件路径仅大小写不同，请分开处理。')
    paths.add(key)
    files++
    ensureTab(session.workspace, file)
    const before = await session.text(file, signal)
    session.check(signal)
    const item = replaceIn(file, before, pattern, pick, value)
    if (!item) continue
    bytes += Math.max(validateText(before), file.tab?.base?.size ?? 0) + validateText(item.change.text)
    if (bytes > BATCH_BYTES) throw Error('变更前后的内容超过 6 MiB，请分批选择文件。')
    hits += item.change.occurrences!
    changes.push(item)
    if (changes.length % 5 === 0) await new Promise<void>((done) => setTimeout(done, 0))
  }
  session.check(signal)
  if (files !== selection.size) throw Error('查找结果已变更，请重新选择。')
  if (!hits) throw Error('已选位置的文字与替换内容相同。')
  for (const row of changes) ensureTab(session.workspace, row.file)
  const title = value
    ? '替换 ' + label(session.spec.query) + ' 为 ' + label(value)
    : '删除 ' + label(session.spec.query)
  return { session, changes, hits, skipped: selectedTotal(selection) - hits, value, title }
}

export async function stageReplacement(preview: Preview, signal: AbortSignal) {
  const { session, changes, title } = preview
  const { workspace, lease } = session
  session.check(signal)
  for (const { file } of changes) ensureTab(workspace, file)
  const { tabs, active } = workspace.getState()
  const selected = changes.find((row) => row.file.path === active) ?? changes[0]
  const files = changes.map((row) => row.change)
  const versions = new Map(changes.map(({ file }) => [file.path, file.version]))
  const sources = files.map(({ path, before }) => ({ path, text: before }))
  await workspace.stageReplace({ lease, tabs, sources, versions }, files, title, signal)
  return selected
}
