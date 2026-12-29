import { BATCH_BYTES, MAX_EDITS, relativeName, utf8, validateText } from '../files'
import type { SymbolSpot } from './protocol'

export interface TextEdit {
  from: number
  to: number
  insert: string
  /** Offset and length of the resulting identifier within the complete replacement. */
  offset: number
  length: number
}
export type RenameFile = { path: string; before: string; text: string; edits: TextEdit[] }

export function proposedName(old: string, input: string) {
  const value = input.trim()
  return old.startsWith('#') && value && !value.startsWith('#') ? '#' + value : value
}

export function nameProblem(old: string, next: string) {
  if (!next || next === '#') return '请输入新名称。'
  if (old === next) return '新名称与原名称相同。'
  if (next.length > 180) return '新名称过长，请缩短到 180 个字符以内。'
  if (next.startsWith('#') !== old.startsWith('#')) return '重命名不能改变成员的私有标记。'
  if (!/^#?[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(next))
    return '请输入有效的 JS 或 TS 标识符。首字符不能是数字，名称中不能包含空格。'
}

export const replacement = (spot: SymbolSpot, name: string) =>
  (spot.prefix ?? '') + name + (spot.suffix ?? '')

/** Apply only the exact compiler-provided spans. The preview and the worker's
 * validation run the same code against their matching, immutable snapshots. */
export function renameFiles(rows: SymbolSpot[], name: string, read: (path: string) => string | undefined) {
  const groups = new Map<string, SymbolSpot[]>()
  for (const spot of rows) {
    const list = groups.get(spot.path) ?? []
    list.push(spot)
    groups.set(spot.path, list)
  }
  if (!groups.size) throw new Error('请勾选要修改的位置。')
  if (groups.size > MAX_EDITS) throw new Error('每批最多改动 ' + MAX_EDITS + ' 个文件，请缩小选择范围。')
  const output: RenameFile[] = []
  let bytes = 0
  for (const [path, spots] of groups) {
    const before = read(relativeName(path))
    if (before === undefined) throw new Error('无法取得 ' + path + ' 的分析快照，请重新查找。')
    let cursor = 0
    const edits: TextEdit[] = []
    const chunks: string[] = []
    for (const spot of spots.sort((a, b) => a.start - b.start)) {
      const from = spot.start,
        to = from + spot.length
      if (from < cursor || to > before.length || !spot.length || before.slice(from, to) !== spot.name)
        throw new Error(path + ' 的符号位置重叠或内容已变，请重新查找。')
      const insert = replacement(spot, name)
      if (insert === spot.name) continue
      edits.push({ from, to, insert, offset: spot.prefix?.length ?? 0, length: name.length })
      chunks.push(before.slice(cursor, from), insert)
      cursor = to
    }
    if (!edits.length) continue
    chunks.push(before.slice(cursor))
    const text = chunks.join('')
    bytes += utf8.encode(before).length + validateText(text)
    if (bytes > BATCH_BYTES) throw new Error('修改前后合计超出 6 MiB，请减少本次选择的文件。')
    output.push({ path, before, text, edits })
  }
  if (!output.length) throw new Error('没有产生实际修改。')
  return output
}

/** Map positions in the original document into the proposed document.
 * Definition checks can revisit a hot declaration thousands of times. */
export function offsetMap(edits: TextEdit[]) {
  let delta = 0
  const offsets = edits.map((edit) => {
    delta += edit.insert.length - (edit.to - edit.from)
    return delta
  })
  return (source: number) => {
    let low = 0,
      high = edits.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (edits[middle].from <= source) low = middle + 1
      else high = middle
    }
    const index = low - 1
    if (index < 0) return source
    const edit = edits[index]
    return source < edit.to ? edit.from + (offsets[index - 1] ?? 0) + edit.offset : source + offsets[index]
  }
}

export function inverseEdits(file: RenameFile): TextEdit[] {
  let delta = 0
  return file.edits.map((e) => {
    const from = e.from + delta
    delta += e.insert.length - (e.to - e.from)
    return {
      from,
      to: from + e.insert.length,
      insert: file.before.slice(e.from, e.to),
      offset: 0,
      length: e.to - e.from,
    }
  })
}
