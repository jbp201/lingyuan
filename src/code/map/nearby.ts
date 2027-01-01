import type { Request } from '../lookup/schema'
import { leaf, mainName, near, scriptName, stem, testFile } from './names'
import type { Graph, Part, Result, Role, Row, Unit } from './types'

const location = (path: string, role: Role): Row => ({ path, role, line: 1, column: 1 })
const matches = (part: Part, term: string) =>
  part.name === term || (!!part.owner && part.owner + '.' + part.name === term)
function declaration(unit: Unit, p: Part, role: Role = 'section'): Row {
  return {
    path: unit.path,
    role,
    name: p.name,
    owner: p.owner,
    kind: p.kind,
    line: p.line,
    column: p.column,
    length: p.name.length,
    range: [p.start, p.end],
  }
}
function edges(units: Unit[]) {
  const incoming = new Map<string, Row[]>()
  for (const unit of units) {
    for (const link of unit.edges) {
      if (unit.path === link.to) continue
      const rows = incoming.get(link.to) ?? []
      rows.push({
        path: unit.path,
        line: link.line,
        column: link.column,
        kind: link.kind,
        role: testFile(unit.path) ? 'testImport' : 'incoming',
      })
      incoming.set(link.to, rows)
    }
  }
  return incoming
}

function moduleRow(unit: Unit, incoming: Map<string, Row[]>, role: Role = 'module'): Row {
  const key =
    unit.parts.find((item) => item.top && item.kind !== '变量') ?? unit.parts.find((item) => item.top)
  const row = key ? declaration(unit, key, role) : location(unit.path, role)
  return {
    ...row,
    lines: unit.lines,
    imports: unit.edges.length,
    importers: incoming.get(unit.path)?.length ?? 0,
  }
}

function reading(start: number, end: number, at: number) {
  if (end - start < 44) return { startLine: start, endLine: end }
  const first = Math.max(start, Math.min(at - 12, end - 24))
  return { startLine: first, endLine: Math.min(end, first + 24) }
}

function scope(result: Result, unit: Unit, line: number, column?: number) {
  if (line > unit.lines || (column !== undefined && unit.width !== undefined && column > unit.width + 1))
    throw Error('光标位置已变化，请核对保存版行列。')
  const possible = unit.parts.filter(
    (p) =>
      p.start <= line &&
      p.end >= line &&
      (column === undefined ||
        ((p.start !== line || column >= p.startColumn) && (p.end !== line || column <= p.endColumn + 1))),
  )
  possible.sort((a, b) => a.end - a.start - (b.end - b.start) || b.start - a.start || b.column - a.column)
  const first = possible[0]
  const peers = possible.filter((p) => p.start === first?.start && p.end === first?.end)
  const many = column === undefined && peers.length > 1
  if (many) result.notes.push('同一行有多个声明，请提供精确列号。')
  for (const found of possible) {
    result.rows.push({
      ...declaration(unit, found, many ? 'candidate' : 'scope'),
      read: reading(found.start, found.end, line),
    })
  }
  if (!result.rows.length) {
    result.notes.push('该行没有可确认的所在声明，只提供附近阅读范围。')
    result.rows.push({
      path: unit.path,
      line,
      column: column ?? 1,
      role: 'module',
      kind: '当前位置',
      read: reading(1, unit.lines, line),
    })
  }
  if (column && unit.width && unit.width > 768 && column > 160) {
    for (const row of result.rows) row.read = { startLine: line, endLine: line, startColumn: column }
  }
  if (result.rows.length > 1 && !many) result.notes.push('按从内到外排列。')
  result.notes.push('本次仅核对这份文件的保存版。')
  return result
}

/** A compact neighbourhood, never a guessed call graph. Edge coordinates
 * point to real imports. Test names alone are candidates, never dependencies. */
export function nearby(graph: Graph, request: Request): Result {
  const all = [...graph.units.values()]
  const back = edges(all)
  const result: Result = { rows: [], notes: [], partial: graph.partial }
  const { path, symbol: term, line, column } = request
  const { rows, notes } = result
  if (graph.drafts) notes.push('只查保存版，未包括草稿。')
  if (graph.partial) notes.push('扫描范围或语法树不完整；未列出不表示不存在。')
  let unit = path ? graph.units.get(path) : undefined
  if (path && !unit) {
    const choices = all.filter((item) => leaf(item.path) === path)
    if (choices.length !== 1 || graph.partial) {
      notes.push('请用确切的项目相对路径重查。')
      for (const choice of choices) rows.push(moduleRow(choice, back, 'candidate'))
      return result
    }
    unit = choices[0]
  }
  let selected: Part | undefined
  if (term) {
    const choices = unit ? [unit] : all
    const hits = choices.flatMap((u) => u.parts.filter((p) => matches(p, term)).map((p) => ({ u, p })))
    const names = choices.filter((u) => leaf(u.path) === term || scriptName(u.path) === term)
    if (hits.length === 1 && names.every((u) => u === hits[0].u)) {
      unit = hits[0].u
      selected = hits[0].p
    } else if (!hits.length && names.length === 1) unit = names[0]
    else {
      for (const { u, p } of hits.slice(0, 1800)) rows.push(declaration(u, p, 'candidate'))
      for (const item of names)
        if (!hits.some((h) => h.u === item)) rows.push(moduleRow(item, back, 'candidate'))
      if (hits.length > 1800 || rows.length > 1800) {
        rows.length = 1800
        result.partial = true
        notes.push('同名候选较多，只显示前 1,800 处。请指定相对路径缩小范围。')
      }
      if (!rows.length && !unit) {
        const word = term.toLowerCase()
        for (const candidate of all.filter((u) => u.path.toLowerCase().includes(word)))
          rows.push(moduleRow(candidate, back, 'candidate'))
      }
      notes.push(
        rows.length
          ? '未能唯一确定，请选择一个文件或指定具体行。'
          : '未找到对应声明。可在符号面板或项目查找中进一步核对。',
      )
      return result
    }
  }
  if (!unit) {
    const rank = (u: Unit) =>
      Math.min(28, u.edges.length * 2 + (back.get(u.path)?.length ?? 0) * 3) +
      (mainName(u.path) ? 36 : 0) -
      (testFile(u.path) ? 30 : 0)
    all.sort((a, b) => rank(b) - rank(a) || a.path.localeCompare(b.path))
    for (const item of all) rows.push(moduleRow(item, back))
    notes.push('按常见主文件名和已识别的关联数排序，不代表启动顺序。')
    return result
  }
  const center = unit
  result.center = center.path
  if (center.broken) notes.push('当前文件语法不完整或过于复杂，不推断声明和依赖。')
  if (line !== undefined) return scope(result, center, line, column)
  const same = (r1: Row, r2: Row) =>
    near(center.path, r2.path) - near(center.path, r1.path) || r1.path.localeCompare(r2.path)
  const users = (back.get(center.path) ?? []).sort(same)
  const dependencies: Row[] = center.edges
    .filter((e) => e.to !== center.path && graph.units.has(e.to))
    .map((edge) => ({ ...location(edge.to, 'imports'), kind: edge.kind, via: edge.line }))
  const activeTests = users.filter((r) => r.role === 'testImport')
  if (all.some((item) => item !== center && (item.external || item.dynamic)))
    notes.push('仅按直接引入统计，未解析的别名、外部包和动态加载不计入。')
  const others = users.filter((r) => r.role !== 'testImport')
  const direct = new Set([...users, ...dependencies].map((r) => r.path))
  const candidates = all
    .filter(
      (u) =>
        !testFile(center.path) &&
        testFile(u.path) &&
        !direct.has(u.path) &&
        stem(u.path) === stem(center.path),
    )
    .map((u) => location(u.path, 'testCandidate'))
    .sort(same)
  if (selected) {
    rows.push({
      ...declaration(center, selected, 'scope'),
      read: reading(selected.start, selected.end, selected.line),
    })
    notes.push('关联基于整个模块。具体用法可在符号面板查引用。')
  } else
    rows.push({
      ...location(center.path, 'module'),
      lines: center.lines,
      imports: center.edges.length,
      importers: users.length,
    })
  const parts = center.parts
    .filter((p) => p !== selected && (p.top || p.kind === '方法'))
    .map((p) => declaration(center, p))
  const groups = [parts, dependencies, others, activeTests, candidates]
  // Round-robin the relation kinds so a large import block cannot hide the
  // first caller or test on the first page.
  for (let i = 0; i < Math.max(...groups.map((g) => g.length)); i++)
    for (const group of groups) if (group[i]) rows.push(group[i])
  const absent = center.edges.length - dependencies.length
  if (center.external || center.dynamic || absent)
    notes.push(
      '外部、歧义或未载入 ' + (center.external + absent) + ' 项，动态 ' + center.dynamic + ' 项，未跟随。',
    )
  if (candidates.length) notes.push('测试候选仅按文件名匹配。没有运行测试。')
  else if (activeTests.length) notes.push('按文件名识别测试，未实际执行。')
  return result
}
