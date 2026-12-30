import type { SourceFile } from '../../contracts'
import type { Symbols, SymbolSpot } from '../../compiler/protocol'
import type { Request } from '../schema'
import { LocalModules } from './modules'
import { key, parseUnit, type Declaration, type Unit, type Use } from './syntax'

const maximum = 1800
const candidatesLimit = 40
export type Answer = { finding: Symbols; incomplete: boolean; proof: Map<string, string[]> }

function lineOf(unit: Unit, start: number) {
  let low = 0,
    high = unit.lines.length
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (unit.lines[mid] <= start) low = mid
    else high = mid
  }
  return low + 1
}
function spot(unit: Unit, token: Use | Declaration, role?: SymbolSpot['role'], kind?: string): SymbolSpot {
  const { start, name, scope } = token
  const line = lineOf(unit, start)
  return {
    path: scope.path,
    start,
    length: name.length,
    line,
    column: start - unit.lines[line - 1] + 1,
    name,
    kind,
    container: scope.owner,
    role,
    snippet: '',
    offset: 0,
  }
}
function hits(unit: Unit, query: Request) {
  const { line, column, symbol } = query
  const first = line === undefined ? 0 : unit.lines[line - 1]
  const last = line === undefined ? Infinity : (unit.lines[line] ?? Infinity)
  if (first === undefined) return { tokens: [], exact: false }
  const at = column === undefined ? undefined : first + column - 1
  const name = symbol && key(symbol)
  const matches: Use[] = []
  for (const item of unit.uses) {
    if (item.start < first || item.start >= last || (name && key(item.name) !== name)) continue
    if (at !== undefined && at >= item.start && at < item.start + item.name.length)
      return { tokens: [item], exact: true }
    if (matches.length <= 300) matches.push(item)
  }
  return { tokens: matches, exact: false }
}

function identify(active: Unit, query: Request, graph: LocalModules, needed?: Set<string>) {
  const { tokens, exact } = hits(active, query)
  const choices = new Map<Declaration, Use>()
  const missing: Use[] = []
  const evidence = new Set<string>()
  const reasons = new Set<string>()
  // A missed cursor without a spelling can only yield candidates on
  // this line. There is no reason to read their imported modules.
  const candidates = tokens.length > 300 || (!query.symbol && !exact)
  for (const use of tokens) {
    const hit = candidates ? undefined : graph.resolve(use, reasons, needed)
    if (!hit) {
      missing.push(use)
      continue
    }
    if (!choices.has(hit.declaration)) choices.set(hit.declaration, use)
    for (const path of hit.proof) evidence.add(path)
  }
  const ambiguous = candidates || choices.size > 1 || (choices.size > 0 && missing.length > 0)
  return { tokens, exact, ambiguous, choices, missing, evidence, reasons }
}

/** One in-memory query. Declarations are compared by identity within the
 * parsed scope graph, never by unqualified spelling across files. */
export class PythonIndex {
  readonly graph: LocalModules
  private readonly budget: { nodes: number }
  private readonly notes = new Set<string>()
  private incomplete = false
  private selected?: ReturnType<typeof identify>
  constructor(
    private query: Request,
    paths: string[],
    mobile: boolean,
  ) {
    this.graph = new LocalModules(paths)
    this.budget = { nodes: mobile ? 140_000 : 320_000 }
  }
  add(files: SourceFile[]) {
    const needed = new Set<string>()
    for (const file of files) {
      if (this.budget.nodes < 0) break
      try {
        const unit = parseUnit(file, this.budget, this.notes)
        this.graph.files.set(file.path, unit)
      } catch (error) {
        this.incomplete = true
        this.notes.add(
          error instanceof Error && error.message === 'limit'
            ? '部分 Python 语法树超出复杂度限制，未继续推断。'
            : '存在语法不完整或暂不支持的 Python 文件，已跳过整份文件。',
        )
      }
    }
    // Walk only the selected tokens' explicit import chains. A references
    // scan fills in other project modules after resolving this anchor.
    const active = this.query.path && this.graph.files.get(this.query.path)
    if (active && !this.selected && this.query.action !== 'symbols') {
      const selection = identify(active, this.query, this.graph, needed)
      if (!needed.size) this.selected = selection
    }
    const resolved = !!this.selected && !this.selected.ambiguous && this.selected.choices.size === 1
    return { paths: [...needed], full: this.budget.nodes < 0, resolved }
  }
  finish(): Answer {
    const { query, graph } = this
    const notes = new Set<string>()
    const proof = new Map<string, string[]>()
    const finding: Symbols = {
      mode:
        query.action === 'symbols'
          ? query.symbol
            ? 'project'
            : 'outline'
          : query.action === 'references'
            ? 'references'
            : 'definition',
      name: query.symbol ?? '',
      count: graph.files.size,
      rows: [],
      notes: [],
      truncated: false,
    }
    const finish = (): Answer => {
      finding.notes = [...notes, ...this.notes]
      return { finding, incomplete: this.incomplete, proof }
    }
    const remember = (file: string, paths: string[]) => {
      const previous = proof.get(file)
      if (!previous) proof.set(file, paths)
      else for (const path of paths) if (!previous.includes(path)) previous.push(path)
    }
    if (query.action === 'symbols') {
      const parts = query.symbol?.split('.').map(key)
      for (const [path, unit] of graph.files) {
        if (!parts && path !== query.path) continue
        for (const declaration of unit.declarations) {
          if (
            parts &&
            (key(declaration.name) !== parts.at(-1) ||
              (parts.length === 2 &&
                (declaration.scope.kind !== 'class' || key(declaration.scope.owner ?? '') !== parts[0])))
          )
            continue
          if (finding.rows.length >= maximum) {
            finding.truncated = true
            return finish()
          }
          finding.rows.push(spot(unit, declaration, undefined, declaration.kind))
        }
      }
      if (!finding.rows.length) notes.add('没有找到对应的 Python 函数、类或方法声明。')
      return finish()
    }
    const active = query.path && graph.files.get(query.path)
    if (!active) return finish()
    const { tokens, exact, ambiguous, choices, missing, evidence, reasons } =
      this.selected ?? identify(active, query, graph)
    if (!tokens.length) {
      notes.add('此处没有匹配的 Python 标识符。请核对保存版和行号。')
      return finish()
    }
    if (ambiguous) {
      finding.ambiguous = true
      const list = [...choices.values(), ...missing].sort((a, b) => a.start - b.start)
      finding.rows = list.slice(0, candidatesLimit).map((token) => spot(active, token))
      finding.truncated = list.length > candidatesLimit || tokens.length > 300
      return finish()
    }
    const [target] = choices.keys()
    if (!target) {
      for (const reason of reasons) notes.add(reason)
      if (!notes.size) notes.add('没有可核验的本地函数、类或方法定义，未推断动态属性。')
      return finish()
    }
    if (query.column !== undefined && !exact)
      notes.add('列号未准确命中，已按同行同名且绑定一致的标识符定位。')
    remember(active.scope.path, [...evidence])
    finding.name = target.name
    finding.kind = target.kind
    finding.rows.push(spot(graph.files.get(target.scope.path)!, target, 'definition', target.kind))
    if (query.action === 'definition') return finish()
    if (target.scope.uncertain || target.scope.bindings.get(key(target.name)) !== target)
      notes.add('此作用域有重名、重绑定或动态定义，无法确认的用法已省略。')
    notes.add('仅含可静态核验的声明、导入与使用，未推断实例类型和运行时属性。')
    for (const [path, unit] of graph.files) {
      for (const use of unit.uses) {
        if ((use.direct && use.direct.kind !== 'import') || (!use.direct && !use.chain)) continue
        const result = graph.resolve(use)
        if (result?.declaration !== target) continue
        if (finding.rows.length >= maximum) {
          finding.truncated = true
          return finish()
        }
        finding.rows.push(spot(unit, use, use.direct ? 'alias' : 'read', target.kind))
        remember(path, result.proof)
      }
    }
    if (graph.collisions) notes.add('发现多个可匹配的模块或同名导出，未采用来源不明的引用。')
    return finish()
  }
}
