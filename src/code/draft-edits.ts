export interface TextEdit {
  from: number
  to: number
  insert: string
  /** Offset and length of a renamed identifier. Restored line blocks use zero for both. */
  offset: number
  length: number
}
export type DraftFile = {
  path: string
  before: string
  text: string
  edits: TextEdit[]
  /** Several adjacent literal matches can share an editor transaction span. */
  occurrences?: number
}

export function inverseEdits(file: DraftFile): TextEdit[] {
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
