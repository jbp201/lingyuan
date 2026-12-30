import { pythonLanguage } from '@codemirror/lang-python'
import type { SourceFile } from '../../contracts'

type Node = ReturnType<typeof pythonLanguage.parser.parse>['topNode']
type Token = { name: string; start: number }
export type Scope = {
  path: string
  kind: 'module' | 'function' | 'class' | 'comprehension'
  parent?: Scope
  owner?: string
  bindings: Map<string, Binding | null>
  uncertain: boolean
}
export type Declaration = Token & {
  kind: 'class' | 'function' | 'method'
  scope: Scope
  body: Scope
  available: number
}
export type Imported = Token & {
  kind: 'import'
  scope: Scope
  spec: string
  member?: string
  /** import p.q binds p, and only the explicit p.q chain is eligible. */
  prefix: string[]
  branches?: Map<string, Imported>
}
export type Binding = Declaration | Imported
export type Use = Token & { scope: Scope; direct?: Binding; chain?: string[] }
export type Unit = {
  scope: Scope
  declarations: Declaration[]
  uses: Use[]
  lines: number[]
}
export type Budget = { nodes: number }
export const key = (name: string) => name.normalize('NFKC')
export const ident = (name: string) => /^[_\p{ID_Start}][_\p{ID_Continue}]*$/u.test(name)
const parseProblem = () => Error('syntax')
const complexity = () => Error('limit')
function children(node: Node) {
  const list: Node[] = []
  for (let v = node.firstChild; v; v = v.nextSibling) {
    if (v.type.isError) throw parseProblem()
    if (v.name !== 'Comment' && v.name !== 'LineEscape') list.push(v)
  }
  return list
}

function declare(scope: Scope, name: string, what: Binding | null) {
  const id = key(name)
  scope.bindings.set(id, scope.bindings.has(id) ? null : what)
}
function scopeFor(path: string, kind: Scope['kind'], outside?: Scope, owner?: string): Scope {
  // A method does not see unqualified names in the class dictionary.
  const parent = outside?.kind === 'class' ? outside.parent : outside
  return { path, kind, parent, owner: owner ?? outside?.owner, bindings: new Map(), uncertain: false }
}

export function parseUnit(source: SourceFile, budget: Budget, notes: Set<string>): Unit {
  const { path, text } = source
  const top = scopeFor(path, 'module')
  const unit: Unit = { scope: top, uses: [], declarations: [], lines: [0] }
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) unit.lines.push(i + 1)
  const root = pythonLanguage.parser.parse(text).topNode
  // Lezer recovers from incomplete input. A recovered subtree cannot be
  // used to prove a binding, even if its damaged token would be skipped.
  const cursor = root.cursor()
  do {
    if (cursor.type.isError) throw parseProblem()
    if (--budget.nodes < 0) throw complexity()
  } while (cursor.next())
  const token = (node: Node): Token => ({ start: node.from, name: text.slice(node.from, node.to) })
  const record = (scope: Scope, node: Node, chain?: string[], direct?: Binding) => {
    unit.uses.push({ ...token(node), scope, chain, direct })
  }
  const block = (scope: Scope, node: Node) => {
    const value = token(node)
    declare(scope, value.name, null)
    unit.uses.push({ ...value, scope })
  }
  function target(n: Node, scope: Scope, depth = 0) {
    if (depth > 96) throw complexity()
    if (n.name === 'VariableName') block(scope, n)
    else if (n.name === 'MemberExpression') {
      // Attribute assignment can replace a function on a module or class.
      // Don't infer an object identity from any such assignment target.
      const base = n.firstChild
      if (base) target(base, scope, depth + 1)
    } else if (
      n.name === 'TupleExpression' ||
      n.name === 'ArrayExpression' ||
      n.name === 'ParenthesizedExpression'
    ) {
      for (const child of children(n)) target(child, scope, depth + 1)
    }
  }
  function imports(node: Node, scope: Scope, direct: boolean) {
    const parts = children(node).filter((n) => n.name !== '(' && n.name !== ')')
    const pos = parts.findIndex((n) => n.name === 'import')
    if (pos < 0) throw parseProblem()
    const from = pos > 0
    const absolute = (components: Node[]) => components.map((n) => key(token(n).name)).join('')
    const spec = from ? absolute(parts.slice(1, pos)) : ''
    if (parts.some((n) => n.name === '*')) {
      notes.add('星号导入可能覆盖同名绑定，已跳过受影响的用法。')
      scope.uncertain = true
      return
    }
    let start = pos + 1
    for (let i = start; i <= parts.length; i++) {
      if (i < parts.length && parts[i].name !== ',') continue
      const group = parts.slice(start, i)
      start = i + 1
      if (!group.length) continue
      const as = group.findIndex((n) => n.name === 'as')
      const original = as < 0 ? group : group.slice(0, as)
      const local = as < 0 ? group[0] : group[as + 1]
      if (!local || local.name !== 'VariableName' || original[0]?.name !== 'VariableName')
        throw parseProblem()
      if (!direct) {
        block(scope, local)
        notes.add('条件导入和条件声明不用于推断定义。')
        continue
      }
      const name = absolute(original)
      const binding: Imported = {
        ...token(local),
        scope,
        kind: 'import',
        spec: from ? spec : name,
        member: from ? name : undefined,
        prefix: !from && as < 0 ? name.split('.').slice(1) : [],
      }
      const previous = scope.bindings.get(key(binding.name))
      if (binding.prefix.length && previous?.kind === 'import' && previous.prefix.length) {
        // "import p.a" and "import p.b" both introduce p, but their
        // qualified members are unambiguous. An alias never enters here.
        const branches = (previous.branches ??= new Map([[previous.spec, previous]]))
        if (!branches.has(binding.spec)) branches.set(binding.spec, binding)
      } else declare(scope, binding.name, binding)
      if (from && as >= 0) record(scope, original[0], undefined, binding)
      record(scope, local, undefined, binding)
    }
  }
  function parameters(node: Node, scope: Scope, outer: Scope, depth: number) {
    let assigned = false
    for (const part of children(node)) {
      if (part.name === ',') assigned = false
      else if (part.name === 'AssignOp') assigned = true
      else if (part.name === 'VariableName' && !assigned) block(scope, part)
      else walk(part, outer, false, depth + 1)
    }
  }
  function definition(node: Node, scope: Scope, direct: boolean, depth: number) {
    const list = children(node)
    const id = list.find((c) => c.name === 'VariableName')
    const isClass = node.name === 'ClassDefinition'
    if (!id || list.some((v) => v.name === 'TypeParamList')) throw parseProblem()
    const here = token(id)
    const body = scopeFor(path, isClass ? 'class' : 'function', scope, here.name)
    const def: Declaration = {
      ...here,
      scope,
      body,
      available: node.to,
      kind: isClass ? 'class' : scope.kind === 'class' ? 'method' : 'function',
    }
    if (direct) {
      declare(scope, here.name, def)
      unit.declarations.push(def)
      record(scope, id, undefined, def)
    } else {
      block(scope, id)
      notes.add('条件导入和条件声明不用于推断定义。')
    }
    for (const part of list) {
      if (part === id) continue
      if (part.name === 'ParamList') parameters(part, body, scope, depth + 1)
      else if (part.name === 'Body') walk(part, body, direct, depth + 1)
      else walk(part, scope, false, depth + 1)
    }
  }
  function member(node: Node, scope: Scope, depth: number) {
    const tail: Node[] = []
    let head = node
    while (head.name === 'MemberExpression' && head.lastChild?.name === 'PropertyName') {
      if (tail.length >= 20) throw complexity()
      tail.unshift(head.lastChild)
      head = head.firstChild!
    }
    if (head.name === 'VariableName') {
      const parts: string[] = []
      for (const id of [head, ...tail]) {
        parts.push(key(token(id).name))
        record(scope, id, [...parts])
      }
    } else {
      if (head !== node) walk(head, scope, false, depth + 1)
      else for (const part of children(node)) walk(part, scope, false, depth + 1)
      // A call/subscript result has no statically established class.
      for (const id of tail) record(scope, id)
    }
  }
  function walk(node: Node, scope: Scope, direct: boolean, depth: number) {
    if (depth > 128) throw complexity()
    const type = node.name
    if (type === 'VariableName') return record(scope, node, [key(token(node).name)])
    if (type === 'MemberExpression') return member(node, scope, depth)
    if (type === 'ImportStatement') return imports(node, scope, direct)
    if (type === 'FunctionDefinition' || type === 'ClassDefinition')
      return definition(node, scope, direct, depth)
    if (!node.firstChild) return
    const list = children(node)
    const inside = (part: Node, inner = scope) => walk(part, inner, false, depth + 1)
    if (type === 'LambdaExpression') {
      const body = scopeFor(path, 'function', scope)
      for (const part of list)
        if (part.name === 'ParamList') parameters(part, body, scope, depth + 1)
        else inside(part, body)
      return
    }
    if (
      type === 'AssignStatement' ||
      type === 'UpdateStatement' ||
      type === 'NamedExpression' ||
      type === 'TypeDefinition'
    ) {
      let frame = scope
      if (type === 'NamedExpression')
        while (frame.kind === 'comprehension' && frame.parent) frame = frame.parent
      let equal = -1
      for (let i = 0; i < list.length; i++)
        if (list[i].name === 'AssignOp' || list[i].name === 'UpdateOp') equal = i
      for (const [i, part] of list.entries()) {
        if (part.name === 'TypeDef' || (equal >= 0 && i > equal)) inside(part)
        else target(part, frame)
      }
      return
    }
    if (type === 'ScopeStatement') {
      for (const part of list) {
        if (part.name !== 'VariableName') continue
        block(scope, part)
        // An explicit global/nonlocal may rebind the outer name at runtime.
        // Do not silently keep linking later calls to the old declaration.
        for (let outer = scope.parent; outer; outer = outer.parent) {
          if (list[0].name === 'global' ? outer.kind === 'module' : outer.kind === 'function')
            declare(outer, token(part).name, null)
        }
      }
      notes.add('global 与 nonlocal 涉及的名称不推断运行时绑定。')
      return
    }
    if (type === 'DeleteStatement' || type === 'CapturePattern') {
      for (const part of list) target(part, scope)
      return
    }
    if (type === 'KeywordPattern') {
      for (const part of list.slice(1)) inside(part)
      return
    }
    if (type === 'WithStatement' || type === 'TryStatement' || type === 'AsPattern') {
      for (const [i, part] of list.entries())
        if (list[i - 1]?.name === 'as') target(part, scope)
        else inside(part)
      return
    }
    if (type === 'Decorator') {
      const chain: string[] = []
      for (const part of list) {
        if (part.name !== 'VariableName') inside(part)
        else {
          chain.push(key(token(part).name))
          record(scope, part, [...chain])
        }
      }
      return
    }
    const comprehension =
      type.endsWith('ComprehensionExpression') || (type === 'ArgList' && list.some((c) => c.name === 'for'))
    if (type === 'ForStatement' || comprehension) {
      const local = comprehension ? scopeFor(path, 'comprehension', scope) : scope
      let binding = false
      for (const part of list) {
        if (part.name === 'for') binding = true
        else if (part.name === 'in') binding = false
        else if (binding) target(part, local)
        else inside(part, local)
      }
      return
    }
    if (type === 'ArgList') {
      for (const [i, part] of list.entries())
        if (!(part.name === 'VariableName' && list[i + 1]?.name === 'AssignOp')) inside(part)
      return
    }
    if (type === 'CallExpression') {
      const callee = text.slice(list[0].from, list[0].to)
      if (
        /(?:^|\.)(?:import_module|__import__|exec|eval|getattr|setattr|delattr|globals|locals)$/.test(
          callee,
        )
      ) {
        notes.add('动态导入、反射或运行时修改无法静态追踪。')
        if (['exec', 'setattr', 'delattr', 'globals', 'locals'].includes(callee)) scope.uncertain = true
      }
    }
    const same = direct && ['Script', 'Body', 'StatementGroup', 'DecoratedStatement'].includes(type)
    for (const part of list) walk(part, scope, same, depth + 1)
  }
  walk(root, top, true, 0)
  unit.uses.sort((a, b) => a.start - b.start)
  return unit
}
