import { completeJSON, responseBudget } from '../find/pages'
import { localReference, maxLocations, maxPaths } from '../lookup/locations'
import type { Session } from '../lookup/run'
import type { Request } from '../lookup/schema'
import { scanMap, verify } from './load'
import { nearby } from './nearby'
import type { Graph, Row } from './types'

export function page(graph: Graph, request: Request, chars?: number) {
  const { center, rows, notes, partial } = nearby(graph, request)
  if (request.line && center) {
    const { line, column = 1 } = request
    if (!rows.some((row) => row.line === line && row.column === column))
      rows.splice(1, 0, { path: center, role: 'focus', line, column })
    notes.push('range 是声明起止行，read 是建议的 read_file 参数。')
  }
  const limit = Math.min(2400, responseBudget(chars))
  const output: Row[] = []
  const versions = new Map<string, string>()
  const { offset } = request
  if (offset && offset >= rows.length) throw Error('本次结果没有这一页，请从 offset 0 重新查询。')
  const pack = () =>
    JSON.stringify({
      action: 'map',
      source: 'saved',
      center,
      scanned: graph.units.size,
      available: graph.total,
      partial: partial || undefined,
      found: rows.length,
      notes: notes.length ? notes : undefined,
      offset: offset || undefined,
      nextOffset: offset + output.length < rows.length ? offset + output.length : undefined,
      rows: output,
    })
  for (const row of rows.slice(offset, offset + maxLocations)) {
    if (!versions.has(row.path) && versions.size >= maxPaths) break
    output.push(row)
    if (output.length === 1 && pack().length > limit) {
      while (notes.length && pack().length > limit) notes.pop()
      if (pack().length > limit)
        output[0] = {
          path: row.path,
          line: row.line,
          column: row.column,
          role: row.role,
          range: row.range,
          read: row.read,
          via: row.via,
        }
    }
    if (pack().length > limit) {
      output.pop()
      break
    }
    versions.set(row.path, graph.versions.get(row.path)!)
  }
  if (!rows.length) while (notes.length > 1 && pack().length > limit) notes.pop()
  const text = pack()
  if ((rows.length && !output.length) || text.length > limit) {
    versions.clear()
    return {
      center,
      versions,
      text: completeJSON(
        { action: 'map', source: 'saved', partial: true, rows: [], notes: ['回执空间不足，请单独查询。'] },
        limit,
      ),
    }
  }
  return { center, versions, text }
}

export async function mapReply(request: Request, session: Session) {
  const graph = await scanMap(request, session)
  session.check()
  const { center, versions, text } = page(graph, request, session.outputChars)
  const touched = new Set(versions.keys())
  if (center) touched.add(center)
  await verify(graph, touched, session)
  session.check()
  return { text, reference: localReference(session.project, versions) }
}
