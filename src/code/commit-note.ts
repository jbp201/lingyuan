import { redact } from '../engine/common'
import { suspectedSecret } from '../folder-guides/model'
import { relativeName } from './files'

const kinds = ['A', 'M', 'D'] as const
const verb = { A: '新增', M: '修改', D: '删除' }
type Change = (typeof kinds)[number]
/** Deliberately excludes file texts, workspace state, branch and identity. */
export type StagedItem = { path: string; change: Change; from: string; to: string }
export type NoteText = { subject: string; body: string }
export type CommitSummary = NoteText & { counts: string[]; omitted: number }
type Field = keyof NoteText
export type Origins = Partial<Record<Field, { review: string; automatic: boolean }>>
const fields: Field[] = ['subject', 'body']
const summaryLabel = /^[\da-f]{10} · (100644|100755) · (LF|CRLF|混合行尾)( · BOM)?$/i

function format(item: StagedItem) {
  if (item.change !== 'M') return ''
  // Read only the fixed mode / line-ending labels from the review.
  const old = summaryLabel.exec(item.from),
    next = summaryLabel.exec(item.to)
  if (!old || !next) return ''
  const notes: string[] = []
  if (old[1] !== next[1]) notes.push('模式 ' + old[1] + ' → ' + next[1])
  if (old[2] !== next[2]) notes.push('行尾 ' + old[2] + ' → ' + next[2])
  if (old[3] !== next[3]) notes.push(next[3] ? '加入 BOM' : '移除 BOM')
  return notes.length ? '（' + notes.join('，') + '）' : ''
}

function publishable(path: string) {
  try {
    return (
      relativeName(path) === path &&
      redact(path) === path &&
      !suspectedSecret(path) &&
      !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}「」]|[^/\s@]+@[^/\s@]+\.[^/\s@]+/u.test(path)
    )
  } catch {
    return false
  }
}

const leaf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const quoted = (name: string) => '「' + name + '」'
type Group = { change: Change; items: StagedItem[] }

function title(files: StagedItem[], groups: Group[], listed: Set<StagedItem>) {
  const numbered = groups.map((g) => verb[g.change] + ' ' + g.items.length + ' 个文件').join('，')
  if (files.length === 1) {
    const { path, change } = files[0]
    const full = verb[change] + quoted(path)
    const name = verb[change] + quoted(leaf(path))
    return full.length <= 72 ? full : name.length <= 72 ? name : numbered
  }
  // The body lists full paths in the same order as the review. Use a short
  // name in the subject only when it distinguishes the file unambiguously.
  const names = files.map((file) => leaf(file.path).toLowerCase())
  function shortName(file: StagedItem) {
    const name = leaf(file.path),
      key = name.toLowerCase()
    const label = names.indexOf(key) === names.lastIndexOf(key) ? name : file.path
    return /^[\p{L}\p{N}._/-]+$/u.test(label) ? label : quoted(label)
  }
  const named = groups
    .map(({ change, items }) => {
      const picks = items.filter((f) => listed.has(f))
      if (!picks.length) return verb[change] + ' ' + items.length + ' 个文件'
      if (picks.length === items.length && items.length <= 2)
        return verb[change] + ' ' + picks.map(shortName).join('、')
      return verb[change] + ' ' + shortName(picks[0]) + ' 等 ' + items.length + ' 个文件'
    })
    .join('，')
  if (named.length <= 54) return named
  // Never abbreviate by cutting through a path, a character or a file count.
  const prefix = files[0].path.split('/').slice(0, -1)
  while (prefix.length && !files.every((item) => item.path.startsWith(prefix.join('/') + '/'))) prefix.pop()
  const scoped = quoted(prefix.join('/')) + '目录' + numbered
  return prefix.length && listed.size === files.length && scoped.length <= 72 ? scoped : numbered
}

/** No inference about purpose, tests, moves or unstaged edits. Emit only
 * complete names and explicit counts, including when the body is too long. */
export function describeIndex(files: StagedItem[]): CommitSummary {
  const groups = kinds
    .map((change) => ({ change, items: files.filter((f) => f.change === change) }))
    .filter((g) => g.items.length)
  const counts = groups.map((g) => verb[g.change] + ' ' + g.items.length)
  const listed = new Set<StagedItem>()
  const lines: string[] = []
  let used = 0
  const rest = { A: 0, M: 0, D: 0 }
  for (const file of files) {
    const row = '- ' + verb[file.change] + ' ' + file.path + format(file)
    // Reserve one final line for exact counts if some paths are omitted.
    if (!publishable(file.path) || used + row.length + 1 > 5920) {
      rest[file.change]++
      continue
    }
    listed.add(file)
    lines.push(row)
    used += row.length + 1
  }
  const omitted = files.length - lines.length
  if (!listed.size) return { subject: '', body: '', counts, omitted }
  if (omitted) {
    const more = kinds
      .filter((k) => rest[k])
      .map((k) => verb[k] + ' ' + rest[k])
      .join('、')
    lines.push('- 另有 ' + omitted + ' 个文件未列路径（' + more + '）')
  }
  const subject = title(files, groups, listed)
  const body =
    files.length === 1 && subject === verb[files[0].change] + quoted(files[0].path) && !format(files[0])
      ? ''
      : lines.join('\n')
  return { subject, body, counts, omitted }
}

/** Origins are in-memory UI metadata, never part of GitMessage. Editing
 * a field removes permission to undo its auto-filled value. */
export function trackText(
  previous: Origins,
  before: NoteText | undefined,
  after: NoteText | undefined,
  review: string,
  automatic = false,
): Origins {
  const next = { ...previous }
  for (const key of fields) {
    if (before?.[key] !== after?.[key]) {
      if (after?.[key]) next[key] = { review, automatic }
      else delete next[key]
    }
  }
  return next
}
export function proposedText(
  value: NoteText,
  source: Origins,
  note: CommitSummary,
  undo: boolean,
): NoteText {
  const next = { subject: value.subject, body: value.body }
  for (const key of fields) {
    if (undo) {
      if (source[key]?.automatic) next[key] = ''
    } else if (!value[key] && note[key]) next[key] = note[key]
  }
  return next
}
