import { normalized, utf8 } from './files'
import type { Observation } from './text-page'

export const patchLimit = 120_000
const endMarker = '\\ No newline at end of file'
const hunkHeader =
  /^@@ -(0|[1-9]\d{0,6})(?:,(0|[1-9]\d{0,6}))? \+(0|[1-9]\d{0,6})(?:,(0|[1-9]\d{0,6}))? @@(?:[ \t].*)?$/u
const invalid = (n: number, why: string) =>
  Error('patch 第 ' + n + ' 块' + why + '。请用 read_file 核对完整原行，或改用 edits。')

// Compare the two exact names against the bound request. In particular,
// never decode, resolve or open a path obtained from the patch itself.
// fileDiff quotes the UTF-8 bytes of non-ASCII names in Git's octal form.
function sameName(raw: string, path: string) {
  // GNU diff may put a tab and an ISO timestamp after the exact filename.
  // A space belongs to the path, and no arbitrary header suffix is accepted.
  const header = raw.replace(/\t(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,9})? [+-]\d{4})?$/u, '')
  if (header === path || header === '"' + path + '"') return true
  if (!header.startsWith('"')) return false
  let quoted = '"'
  for (const value of utf8.encode(path))
    quoted += value >= 127 ? '\\' + value.toString(8).padStart(3, '0') : String.fromCharCode(value)
  return header === quoted + '"'
}
function pair(old: string, next: string, path: string) {
  if (!old?.startsWith('--- ') || !next?.startsWith('+++ ')) return false
  const a = old.slice(4),
    b = next.slice(4)
  return (sameName(a, path) && sameName(b, path)) || (sameName(a, 'a/' + path) && sameName(b, 'b/' + path))
}

type Edit = { before: string; after: string; line: number; column: 1 }

/** Strict single-file unified text diff. Validate every original range
 * against the unmodified read_file evidence before producing any edits. */
export function hunkEdits(path: string, patch: unknown, read?: Observation): Edit[] {
  if (!read || read.file.path !== path || !read.spans.length)
    throw Error('patch 只能修改当前轮已读的已有文件。请先 read_file，新文件用 text。')
  if (
    typeof patch !== 'string' ||
    !patch.length ||
    patch.length > patchLimit ||
    /[\0\p{Cs}]|\r(?!\n)/u.test(patch)
  )
    throw Error('patch 应为不超过 120,000 字符的单文件文本差异。请分批或改用 edits。')
  const lines = normalized(patch).split('\n')
  if (lines.at(-1) === '') lines.pop()
  let i = lines[0] === '='.repeat(67) ? 1 : 0
  if (!pair(lines[i], lines[i + 1], path))
    throw Error(
      'patch 只接受与 path 同名的 --- 和 +++ 文件头，可配对使用 a/ 和 b/。请移除前导信息，勿新建、删除、重命名或更改模式。',
    )
  i += 2
  const text = read.file.text
  const edits: Edit[] = []
  let first = ''
  let cursor = 0,
    oldLine = 1,
    shift = 0,
    length = text.length
  while (i < lines.length) {
    const n = edits.length + 1
    if (n > 50) throw Error('每个 patch 最多 50 块，请拆分后重新读取。')
    const match = hunkHeader.exec(lines[i++])
    if (!match) throw invalid(n, '缺少标准 @@ -旧行,行数 +新行,行数 @@ 块头')
    const line = Number(match[1]),
      removed = Number(match[2] ?? 1)
    const next = Number(match[3]),
      added = Number(match[4] ?? 1)
    if (!line || !removed) throw invalid(n, '没有旧行锚点，插入时须带上至少一行原文作为上下文')
    if (line < oldLine || next !== line + shift - (added ? 0 : 1))
      throw invalid(n, '有范围重叠、逆序或新旧起始行不一致')

    const before: string[] = [],
      after: string[] = []
    let oldEOF = false,
      newEOF = false,
      changed = false
    while (i < lines.length && !lines[i].startsWith('@@')) {
      const raw = lines[i++],
        prefix = raw[0]
      if (raw.startsWith('--- ') && lines[i]?.startsWith('+++ '))
        throw invalid(n, '疑似包含第二份文件头，请为每个文件分别指定 path 与 patch')
      if (prefix !== ' ' && prefix !== '-' && prefix !== '+')
        throw invalid(n, '的行前缀无效，空白上下文行也需要一个空格')
      const noBreak = lines[i] === endMarker
      if (noBreak) i++
      if (noBreak && raw.length === 1) throw invalid(n, '的文件末尾标记没有对应文字')
      const value = raw.slice(1) + (noBreak ? '' : '\n')
      if (prefix !== '+') {
        if (oldEOF) throw invalid(n, '在旧文件末尾标记后还有旧行')
        before.push(value)
        oldEOF = noBreak
      }
      if (prefix !== '-') {
        if (newEOF) throw invalid(n, '在新文件末尾标记后还有新行')
        after.push(value)
        newEOF = noBreak
      }
      if (prefix !== ' ') changed = true
      if (before.length > removed || after.length > added) throw invalid(n, '的行数超过块头声明')
    }
    if (before.length !== removed || after.length !== added)
      throw invalid(n, '的行数与块头不符，请检查是否截断')
    const left = before.join(''),
      right = after.join('')
    if (!changed || left === right) throw invalid(n, '没有实际增删')
    while (oldLine < line) {
      const stop = text.indexOf('\n', cursor)
      if (stop < 0) throw invalid(n, '的起始行不存在')
      if (!first) first = text[cursor]
      cursor = stop + 1
      oldLine++
    }
    const end = cursor + left.length
    if (!read.spans.some((s) => s.from <= cursor && s.to >= end))
      throw invalid(n, '包含未读原文或末尾换行不符，末行无换行时须标注 ' + endMarker)
    if (!text.startsWith(left, cursor)) throw invalid(n, '的原文或上下文不完全一致，不会自动移位')
    if ((oldEOF || newEOF) && (end !== text.length || i < lines.length))
      throw invalid(n, '的无换行标记不在文件末尾')
    if (!first && right) first = right[0]
    edits.push({ line, column: 1, before: left, after: right })
    cursor = end
    oldLine += removed
    shift += added - removed
    length += right.length - left.length
  }
  if (!edits.length) throw invalid(1, '缺少可应用的 @@ 行块')
  if (!length) throw Error('patch 不删除文件。确需清空内容，请完整 read_file 后明确使用空 text。')
  // Deleting the first few lines can also expose an interior BOM.
  if (((first || text[cursor]) === '\uFEFF') !== text.startsWith('\uFEFF'))
    throw Error('patch 不更改文件开头的编码标记。请检查首行与 BOM。')
  // All hunk coordinates refer to the old file. Work upwards so even a
  // change in line count cannot move a pending anchor.
  return edits.reverse()
}
