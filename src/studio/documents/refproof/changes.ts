import type { Paper, Source } from '../../model'
import { allocateCitationKey, publicSource, reservedKeys } from '../../research/citations'
import { anchorAt, anchored } from '../review/notes'
import { inspect, sameDoi, validKey, type Call, type Entry, type Proof } from './audit'

export interface Catalog {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  revision: number
  index: number
}
export interface Candidate {
  source: Source
  index?: number
  catalog?: Catalog
}
export type Start = { key: string; source: Source }
export type Match = {
  row: Entry
  choice?: Candidate
  selected: Set<number>
}
export interface Revision {
  next: Paper
  at: number
  end: number
  edits: { before: Call; after: Call }[]
  renamed: { title: string; from: string; to: string }[]
  added: boolean
  duplicate: boolean
  reordered: number
  source: Source
  formatted: string
}
const invalid = () => Error('文稿、题录或批注位置有变，请关闭后重新核对。')

/** Only change occurrences explicitly listed by the author. A newly
 * attached record gets a free key even when its library key happens to
 * match one of the unresolved markers in the manuscript. */
export function prepare(paper: Paper, proof: Proof, pick: Match): Revision {
  const { choice, row, selected } = pick
  if (!choice || !selected.size) throw Error('请先选择原句和对应的题录。')
  if (!proof.entries.includes(row)) throw invalid()
  const spots = row.calls.filter((hit) => selected.has(hit.at))
  if (
    spots.length !== selected.size ||
    spots.some((v) => v.lock || paper.text.slice(v.at, v.at + v.raw.length) !== v.raw)
  )
    throw invalid()
  const references = paper.references.slice()
  const added = choice.index === undefined
  const reserved = reservedKeys(paper.text, references)
  const renamed: Revision['renamed'] = []
  let source: Source
  if (choice.index !== undefined) {
    const original = references[choice.index]
    if (!original || original !== choice.source) throw invalid()
    // The compiler currently uses the final entry for a repeated key.
    // Retain that binding for every unselected location. Show every newly
    // named shadow record before the change is committed.
    const aliases = references.flatMap((s, i) => (s.key === original.key ? [i] : []))
    if (aliases.length > 100) throw Error('相同标识超过 100 条，请先核对题录文件中的标识。')
    for (const i of aliases) {
      if (i === aliases.at(-1) && validKey(original.key)) continue
      const key = allocateCitationKey(original.key, reserved)
      renamed.push({ title: references[i].title, from: references[i].key, to: key })
      references[i] = { ...references[i], key }
    }
    source = references[choice.index]
  } else {
    if (references.length >= 3000) throw Error('本稿题录已达本次核对上限。请先使用本稿已有题录。')
    source = { ...publicSource(choice.source), key: allocateCitationKey(choice.source.key, reserved) }
    references.push(source)
  }
  if (
    !source.title.trim() &&
    !sameDoi(source) &&
    !source.url?.trim() &&
    !source.authors.some((a) => a.trim())
  )
    throw Error('这条题录缺少可辨认的来源信息，请补充后再匹配。')
  const doi = sameDoi(source)
  const duplicate = !!(added && doi && paper.references.some((s) => sameDoi(s) === doi))
  const parts: string[] = [],
    edits: { start: number; end: number; value: string; position: number }[] = []
  let cursor = 0,
    delta = 0
  for (const point of spots) {
    const start = point.at,
      end = start + point.raw.length
    const value = point.manual
      ? '[@' + source.key + (point.locator ? ', ' + point.locator : '') + ']'
      : '[@' + source.key + point.raw.slice(2 + point.key.length)
    if (start < cursor) throw invalid()
    parts.push(paper.text.slice(cursor, start), value)
    edits.push({ start, end, value, position: start + delta })
    delta += value.length - point.raw.length
    cursor = end
  }
  const text = parts.join('') + paper.text.slice(cursor)
  if (text === paper.text && !renamed.length && !added) throw Error('所选原句已经使用这条题录。')
  const next: Paper = { ...paper, text, references }
  if (text !== paper.text && paper.review?.threads.length) {
    const threads = paper.review.threads.map((t) => {
      const a = t.anchor
      if (!anchored(paper.text, a)) return t
      let at = a.start
      for (const edit of edits) {
        if (edit.start >= a.start + a.quote.length) break
        if (edit.end > a.start) throw invalid()
        at += edit.value.length - (edit.end - edit.start)
      }
      if (text.slice(at, at + a.quote.length) !== a.quote) throw invalid()
      return { ...t, anchor: anchorAt(text, at, a.quote.length) }
    })
    next.review = { ...paper.review, threads }
  }
  const updated = inspect(next)
  const actual = new Map(updated.calls.map((c) => [c.at, c]))
  const bound = updated.attached.find((item) => item.source === source)
  if (!bound?.order) throw invalid()
  const result = edits.map((edit, i) => {
    const after = actual.get(edit.position)
    if (
      !after ||
      after.raw !== edit.value ||
      after.key !== source.key ||
      after.locator !== spots[i].locator
    )
      throw invalid()
    return { before: spots[i], after }
  })
  // Prove that all remaining markers survive this edit with the same
  // bibliographic identity. Re-numbering based on first use is displayed.
  let reordered = 0,
    shift = 0,
    index = 0
  const known = new Map(paper.references.map((s) => [s.key, s]))
  const now = new Map(references.map((s) => [s.key, s]))
  for (const prior of proof.calls) {
    while (index < edits.length && edits[index].end <= prior.at) {
      const e = edits[index++]
      shift += e.value.length - (e.end - e.start)
    }
    if (selected.has(prior.at)) continue
    const after = actual.get(prior.at + shift)
    if (!after || after.raw !== prior.raw || known.get(prior.key) !== now.get(prior.key)) throw invalid()
    if (after.label !== prior.label) reordered++
  }
  if (updated.calls.length !== proof.calls.length + (row.manual ? spots.length : 0)) throw invalid()
  return {
    next,
    at: edits[0].position,
    end: edits[0].position + edits[0].value.length,
    source,
    formatted: bound.formatted,
    edits: result,
    renamed,
    added,
    duplicate,
    reordered,
  }
}
