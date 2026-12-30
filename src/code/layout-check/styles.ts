import type { StyleRequest } from './contract'
import type { Issue, Report } from './result'
import { spans, type Measurement } from './render'
import type { Saved } from './saved'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'

function coordinate(text: string, at: number) {
  let line = 1,
    start = 0
  for (let i = text.indexOf('\n'); i !== -1 && i < at; i = text.indexOf('\n', i + 1)) {
    line++
    start = i + 1
  }
  return { line, column: at - start + 1 }
}

// CSSOM observations are hints, not file capabilities. Resolve them against
// the exact HTML or linked CSS inputs in this saved snapshot. Neither
// selectors nor CSS values leave the local inspection.
export async function includeStyles(
  saved: Saved,
  scans: Measurement[],
  report: Report,
  signal: AbortSignal,
) {
  const request: StyleRequest = { texts: [], queries: [] }
  const targets: { item: Issue; width: number; path: string; start: number }[] = []
  const seen = new Map<string, number>()
  for (const scan of scans) {
    for (const hint of scan.hints) {
      const row = scan.report.items.find((r) => r.node === hint.node && r.code === 'overflow')
      if (!row?.id) continue
      const pos = saved.projection.positions[Number(row.id)]
      if (!pos) continue
      const item = report.issues.find(
        (i) => i.code === 'overflow' && i.line === pos.line && i.column === pos.column,
      )
      if (!item) continue
      let path = saved.path,
        start = 0,
        text: string
      if (hint.owner === -1) {
        if (!pos.inline || hint.selector !== '.x') continue
        const [from, to] = pos.inline
        const raw = saved.file(path)?.text.slice(from, to)
        if (!raw || /[{}]/.test(raw)) continue
        text = '.x{' + raw + '}'
        start = from - 3
      } else {
        const origin = saved.origins[hint.owner]
        if (!origin) continue
        path = origin.path
        if (suspectedSecret(path) || redact(path) !== path) continue
        start = origin.start
        text = saved.layout.styles[hint.owner].text
      }
      const key = path + ':' + start
      let sheet = seen.get(key)
      if (sheet === undefined) {
        sheet = request.texts.push(text) - 1
        seen.set(key, sheet)
      }
      request.queries.push({ sheet, selector: hint.selector, property: hint.property })
      targets.push({ item, width: scan.report.width, path, start })
    }
  }
  if (!targets.length) return
  const values = await spans(request, signal)
  signal.throwIfAborted()
  for (const [i, offset] of values.entries()) {
    if (offset === null || !Number.isSafeInteger(offset) || offset < 0) continue
    const { item, width, path, start } = targets[i]
    const { property } = request.queries[i]
    const text = saved.file(path)?.text
    if (!text || text.slice(start + offset, start + offset + property.length).toLowerCase() !== property)
      continue
    const { line, column } = coordinate(text, start + offset)
    const related = (item.related ??= [])
    const previous = related.find((r) => r.path === path && r.line === line && r.column === column)
    if (previous) {
      if (!previous.at.includes(width)) previous.at.push(width)
    } else if (related.length < 2) related.push({ path, line, column, property, at: [width] })
  }
}
