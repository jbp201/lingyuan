import { javascript } from '@codemirror/lang-javascript'
import { parseUnit, type Imported } from '../lookup/python/syntax'
import { LocalModules } from '../lookup/python/modules'
import { showable } from '../after-edit/visibility'
import type { SourceFile } from '../contracts'
import type { Batch, Edge, Part, Point, Unit } from './types'

const parsers = {
  js: javascript().language.parser,
  jsx: javascript({ jsx: true }).language.parser,
  ts: javascript({ typescript: true }).language.parser,
  tsx: javascript({ typescript: true, jsx: true }).language.parser,
}
type Node = ReturnType<typeof parsers.js.parse>['topNode']
const kinds: Record<string, string> = {
  FunctionDeclaration: '函数',
  ClassDeclaration: '类',
  MethodDeclaration: '方法',
  InterfaceDeclaration: '接口',
  TypeAliasDeclaration: '类型',
  EnumDeclaration: '枚举',
  NamespaceDeclaration: '命名空间',
}
const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts']
const namePattern = /^#?[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u

// Only choose a unique literal target in the allowed inventory. Resolution
// never tries a filesystem path, package lookup or runtime-specific loader.
function relative(from: string, spec: string, available: Set<string>) {
  if (!/^\.\.?\//.test(spec) || /[\\?#:\p{C}]/u.test(spec) || spec.length > 620) return
  const stack = from.split('/').slice(0, -1)
  for (const part of spec.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!stack.length) return
      stack.pop()
    } else stack.push(part)
  }
  const path = stack.join('/')
  const matches = new Set<string>()
  function consider(value: string) {
    if (available.has(value) && !value.endsWith('.py')) matches.add(value)
  }
  if (/\.[cm]?[jt]sx?$/i.test(path)) {
    consider(path)
    if (/js[x]?$/i.test(path)) consider(path.replace(/js(x?)$/i, 'ts$1'))
  } else
    for (const ext of extensions) {
      consider(path + ext)
      consider((path ? path + '/' : '') + 'index' + ext)
    }
  return matches.size === 1 ? [...matches][0] : undefined
}

class Outline {
  readonly starts = [0]
  readonly unit: Unit
  readonly text: string
  private edges = new Set<string>()
  constructor(
    file: SourceFile,
    private request: Pick<Batch, 'line' | 'term'>,
  ) {
    this.text = file.text
    for (let i = file.text.indexOf('\n'); i >= 0; i = file.text.indexOf('\n', i + 1))
      this.starts.push(i + 1)
    this.unit = {
      path: file.path,
      parts: [],
      edges: [],
      lines: this.starts.length,
      external: 0,
      dynamic: 0,
      limited: false,
      broken: false,
    }
    if (request.line && request.line <= this.starts.length)
      this.unit.width =
        (this.starts[request.line] ?? this.text.length + 1) - 1 - this.starts[request.line - 1]
  }
  point(index: number): Point {
    let left = 0,
      right = this.starts.length
    while (left + 1 < right) {
      const next = (left + right) >>> 1
      if (this.starts[next] <= index) left = next
      else right = next
    }
    return { line: left + 1, column: index - this.starts[left] + 1 }
  }
  safe(line: number) {
    const from = this.starts[line - 1],
      end = (this.starts[line] ?? this.text.length + 1) - 1
    return end - from <= 1024 && showable(this.text.slice(from, end))
  }
  part(from: number, to: number, at: number, name: string, kind: string, top: boolean, owner?: string) {
    if (!name || name.length > 120 || !namePattern.test(name)) return
    const { parts } = this.unit
    const pos = this.point(at)
    if (!this.safe(pos.line)) {
      this.unit.limited = true
      return
    }
    const start = this.point(from)
    let last = to - 1
    while (last > at && /[\r\n\t ]/.test(this.text[last])) last--
    const end = this.point(last)
    const line = this.request.line
    const wanted =
      (line && start.line <= line && line <= end.line) ||
      (this.request.term && [name, owner ? owner + '.' + name : ''].includes(this.request.term))
    if ((parts.length >= 320 && !wanted) || parts.length >= 380) {
      this.unit.limited = true
      return
    }
    const item: Part = {
      ...pos,
      name,
      kind,
      top,
      start: start.line,
      startColumn: start.column,
      end: end.line,
      endColumn: end.column,
    }
    if (owner && owner.length <= 120 && namePattern.test(owner) && showable(owner)) item.owner = owner
    parts.push(item)
  }
  edge(at: number, to: string | undefined, kind: Edge['kind']) {
    if (!to) {
      this.unit.external++
      return
    }
    if (this.edges.has(to)) return
    if (this.unit.edges.length >= 144) {
      this.unit.limited = true
      return
    }
    const point = this.point(at)
    if (!this.safe(point.line)) {
      this.unit.limited = true
      return
    }
    this.unit.edges.push({ ...point, to, kind })
    this.edges.add(to)
  }
}

function scanScript(index: Outline, allowed: Set<string>) {
  const { path } = index.unit
  const mode = /\.tsx$/i.test(path)
    ? 'tsx'
    : /\.jsx$/i.test(path)
      ? 'jsx'
      : /\.[cm]?ts$/i.test(path)
        ? 'ts'
        : 'js'
  const text = index.text
  const slice = (n: Node) => text.slice(n.from, n.to)
  const requires: Node[] = []
  let shadowed = false
  let left = 440000
  const link = (spec: Node, kind: Edge['kind']) => {
    const token = slice(spec)
    const raw = token.charAt(0) === token.at(-1) ? token.slice(1, -1) : ''
    index.edge(spec.from, relative(path, raw, allowed), kind)
  }
  const id = (node: Node) =>
    node.getChild('VariableDefinition') ??
    node.getChild('PropertyDefinition') ??
    node.getChild('TypeDefinition')
  parsers[mode].parse(text).iterate({
    enter(visit) {
      if (--left < 0) throw Error('limit')
      if (visit.type.isError) {
        index.unit.broken = true
        return false
      }
      if (visit.name === 'DynamicImport') {
        index.unit.dynamic++
        return false
      }
      if (visit.name === 'VariableDefinition' && text.slice(visit.from, visit.to) === 'require')
        shadowed = true
      if (visit.name === 'CallExpression') {
        const node = visit.node,
          fn = node.firstChild
        if (fn?.name === 'VariableName' && slice(fn) === 'require') {
          const args = node.getChild('ArgList')
          const arg = args?.firstChild?.nextSibling
          if (arg?.name === 'String' && arg.nextSibling?.name === ')') requires.push(arg)
          else index.unit.dynamic++
        }
      }
      if (visit.name === 'ImportDeclaration' || visit.name === 'ExportDeclaration') {
        const node = visit.node,
          spec = node.getChild('String')
        if (spec && node.parent?.name === 'Script')
          link(
            spec,
            node.name === 'ExportDeclaration' ? 'reexport' : node.getChild('type') ? 'type' : 'import',
          )
        else if (node.name === 'ImportDeclaration' && !spec) index.unit.external++
      }
      const variable = visit.name === 'VariableDeclaration' || visit.name === 'PropertyDeclaration'
      if (!variable && !Object.hasOwn(kinds, visit.name)) return
      const node = visit.node
      const exported = node.parent?.name === 'ExportDeclaration'
      const declaration = exported ? node.parent! : node
      const top = declaration.parent?.name === 'Script'
      let scope = declaration.parent,
        owner: string | undefined
      for (let i = 0; i < 15 && scope && scope.name !== 'Script'; i++, scope = scope.parent) {
        if (!Object.hasOwn(kinds, scope.name) && scope.name !== 'VariableDeclaration') continue
        const parent = id(scope)
        if (parent) owner = slice(parent)
        break
      }
      if (variable) {
        for (const item of node.getChildren(
          visit.name === 'PropertyDeclaration' ? 'PropertyDefinition' : 'VariableDefinition',
        )) {
          const value =
            item.nextSibling?.name === 'Equals'
              ? item.nextSibling.nextSibling
              : item.nextSibling?.name === 'TypeAnnotation'
                ? item.nextSibling.nextSibling?.nextSibling
                : null
          const routine = value?.name === 'ArrowFunction' || value?.name === 'FunctionExpression'
          if (!routine && !top) continue
          index.part(
            declaration.from,
            value?.to ?? item.to,
            item.from,
            slice(item),
            routine ? '函数' : '变量',
            top,
            owner,
          )
        }
      } else {
        const name = id(node)
        if (name)
          index.part(declaration.from, node.to, name.from, slice(name), kinds[node.name], top, owner)
      }
    },
  })
  for (const arg of requires)
    if (shadowed) index.unit.external++
    else link(arg, 'require')
}

function scanPython(index: Outline, source: SourceFile, modules: LocalModules) {
  const notes = new Set<string>()
  const unit = parseUnit(source, { nodes: 420000 }, notes)
  if (notes.size) index.unit.limited = true
  for (const item of unit.declarations) {
    index.part(
      item.start,
      item.available,
      item.start,
      item.name,
      item.kind === 'method' ? '方法' : item.kind === 'class' ? '类' : '函数',
      item.scope === unit.scope,
      item.scope.owner,
    )
  }
  const seen = new Set<Imported>()
  for (const use of unit.uses) {
    if (
      (use.name === '__import__' || use.name === 'import_module') &&
      /^\s*\(/.test(index.text.slice(use.start + use.name.length, use.start + use.name.length + 32))
    )
      index.unit.dynamic++
    const link = use.direct
    if (!link || link.kind !== 'import' || seen.has(link)) continue
    seen.add(link)
    if (link.scope !== unit.scope || unit.scope.uncertain) {
      index.unit.external++
      continue
    }
    index.edge(link.start, modules.moduleFile(link), 'import')
  }
}

export function scanner(inventory: string[]) {
  const allowed = new Set(inventory)
  const modules = new LocalModules(inventory.filter((path) => /\.py$/i.test(path)))
  return (file: SourceFile, request: Pick<Batch, 'line' | 'term'>) => {
    if (!allowed.has(file.path)) throw Error('unavailable')
    const index = new Outline(file, request)
    try {
      if (/\.py$/i.test(file.path)) scanPython(index, file, modules)
      else scanScript(index, allowed)
    } catch {
      index.unit.broken = true
    }
    // A recovered parse does not prove a source range or relationship.
    if (index.unit.broken) {
      index.unit.edges = []
      index.unit.parts = []
    }
    return index.unit
  }
}
