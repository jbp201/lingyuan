import type {
  DefinitionInfo,
  Diagnostic,
  NavigationTree,
  Node,
  Program,
  RenameLocation,
  SourceFile,
  TextSpan,
} from 'typescript-browser'
import {
  getDefinitionAndBoundSpan,
  getRenameInfo,
  getTokenAtPosition,
  getTouchingPropertyName,
  implementationsFor,
  identifierName,
  isIdentifier,
  isPrivateIdentifier,
  isStringLiteralLike,
  isImportSpecifier,
  isImportClause,
  isNamespaceImport,
  outlineFor,
  referencesFor,
  renameFor,
  symbolsFor,
} from 'virtual:lingyuan-compiler'
import type { Issue } from '../syntax'
import { nameProblem, offsetMap, renameFiles, type RenameFile } from './rename'
import { identify } from '../lookup/identify'
import { typeHint } from './type-hint'
import {
  spotKey,
  supported,
  type SymbolQuery,
  type SymbolSpot,
  type Symbols,
  type RenameCheck,
} from './protocol'

const MAX_OUTLINE = 1800
const MAX_SYMBOLS = 240
const MAX_REFERENCES = 1600
const MAX_RENAME = 4000
const MAX_EXISTING_NAMES = 1000

type Environment = {
  base: string
  program: Program
  file: SourceFile
  editable: (name: string) => boolean
  project: (changes: RenameFile[]) => Program
  diagnostic: (issue: Diagnostic) => Issue
}
// CodeMirror and the workspace split normalized text at LF. TypeScript also
// treats U+2028 and U+2029 as line endings. Keep the compiler's UTF-16 offsets
// but present and accept the coordinates the editor actually displays.
const lines = new WeakMap<SourceFile, readonly number[]>()
function editorLines(file: SourceFile) {
  const known = lines.get(file)
  if (known) return known
  const raw = file.getLineStarts()
  const isLine = (position: number) => !position || file.text.charCodeAt(position - 1) === 10
  const starts = raw.every(isLine) ? raw : raw.filter(isLine)
  lines.set(file, starts)
  return starts
}
export function editorPosition(file: SourceFile, offset: number) {
  const starts = editorLines(file)
  let line = 0,
    high = starts.length
  while (line + 1 < high) {
    const mid = (line + high) >>> 1
    if (starts[mid] <= offset) line = mid
    else high = mid
  }
  return { line, character: offset - starts[line] }
}

function spot(file: SourceFile, path: string, span: TextSpan, display?: string): SymbolSpot {
  const start = span.start
  const length = span.length
  if (start < 0 || length < 0 || start + length > file.text.length)
    throw new Error('文件内容和编译器位置已不一致，请重新分析。')
  const point = editorPosition(file, start)
  const starts = editorLines(file)
  const begin = starts[point.line]
  const left = Math.max(begin, start - 66)
  const right = Math.min(starts[point.line + 1] ?? file.text.length, start + Math.min(180, length) + 100)
  const prefix = left > begin ? '…' : ''
  const snippet = prefix + file.text.slice(left, right).replace(/[\r\n]+$/g, '')
  const name = display ?? file.text.slice(start, start + Math.min(length, 256))
  return {
    path,
    start,
    length,
    line: point.line + 1,
    column: point.character + 1,
    name,
    snippet,
    offset: start - left + prefix.length,
  }
}
function nameSpan(file: SourceFile, span: TextSpan, name: string) {
  // NavigateToItem spans cover the declaration including modifiers. Prefer its
  // own AST name so a jump selects just the symbol, even with decorators.
  const end = span.start + span.length
  for (let node = getTokenAtPosition(file, span.start); node && node.end <= end; node = node.parent) {
    if ('name' in node) {
      const token = (node as { name?: Node }).name
      if (token && token.getText(file) === name)
        return { start: token.getStart(file), length: token.getWidth(file) }
    }
  }
  const offset = file.text.slice(span.start, Math.min(end, span.start + 1024)).indexOf(name)
  return offset >= 0
    ? { start: span.start + offset, length: name.length }
    : { start: span.start, length: 0 }
}

export function outline(file: SourceFile, path: string): Symbols {
  const rows: SymbolSpot[] = []
  const root = outlineFor(file)
  const notes: string[] = []
  let truncated = false
  function append(nodes: NavigationTree[], depth: number, container?: string) {
    if (depth > 32) {
      truncated = true
      return
    }
    const ordered = nodes.slice().sort((a, b) => a.spans[0].start - b.spans[0].start)
    for (const node of ordered) {
      if (rows.length >= MAX_OUTLINE) {
        truncated = true
        break
      }
      const span = node.nameSpan ?? nameSpan(file, node.spans[0], node.text)
      const name = node.text.slice(0, 220)
      rows.push({ ...spot(file, path, span, name), kind: node.kind, depth, container })
      if (node.childItems?.length) append(node.childItems, depth + 1, name)
    }
  }
  append(root.childItems ?? [], 0)
  if (truncated) notes.push('大纲过长，仅显示前面的符号。可切换到项目符号按名称查询。')
  return { mode: 'outline', name: path, rows, notes, truncated, count: 1 }
}

function locate(file: SourceFile, line: number, column: number) {
  const starts = editorLines(file)
  const at = starts[line - 1] + column - 1
  const end = (starts[line] ?? file.text.length + 1) - 1
  if (!Number.isInteger(at) || column < 1 || at > end) throw new Error('光标位置已变化，请重新选择。')
  return at
}

function symbolsInScope(env: Environment, query: string): Pick<Symbols, 'rows' | 'truncated'> {
  const rows: SymbolSpot[] = []
  // TypeScript 6's dotted NavigateTo matcher skips common class members.
  // Search by declaration, then filter on the compiler-provided container.
  const segments = query.trim().split('.')
  const member = segments.pop()!.trim()
  const parent = segments.at(-1)?.trim().toLowerCase()
  const limit = parent ? 2400 : MAX_SYMBOLS
  const result = symbolsFor(env.program, member, limit + 1)
  for (const item of result) {
    if (parent && !item.containerName?.toLowerCase().includes(parent)) continue
    if (!env.editable(item.fileName)) continue
    if (rows.length === MAX_SYMBOLS) return { rows, truncated: true }
    const file = env.program.getSourceFile(item.fileName)
    if (!file) continue
    const path = item.fileName.slice(env.base.length + 1)
    const span = nameSpan(file, item.textSpan, item.name)
    rows.push({
      ...spot(file, path, span, item.name.slice(0, 220)),
      kind: item.kind,
      container: item.containerName,
    })
  }
  return { rows, truncated: result.length > limit }
}

function watchBindings(env: Environment, rows: SymbolSpot[], changes: RenameFile[], next: string) {
  const { base, program } = env
  const offsets = new Map(changes.map((c) => [base + '/' + c.path, offsetMap(c.edits)]))
  const project = (file: string, at: number) => offsets.get(file)?.(at) ?? at
  const describe = (p: Program, definition?: DefinitionInfo) => {
    if (!definition) return '未能解析'
    const source = p.getSourceFile(definition.fileName)
    if (!source || !env.editable(definition.fileName)) return '内置类型或项目外声明'
    const point = editorPosition(source, definition.textSpan.start)
    return (
      definition.fileName.slice(base.length + 1) + ' · ' + (point.line + 1) + ':' + (point.character + 1)
    )
  }
  const probes: {
    path: string
    start: number
    expected: Set<string>
    length: number
    existing: boolean
    original: DefinitionInfo
  }[] = []
  const observe = (file: SourceFile, at: number, length: number, existing: boolean) => {
    const defs = getDefinitionAndBoundSpan(program, file, at)?.definitions
    if (!defs?.length) return
    const expected = new Set(defs.map((d) => d.fileName + ':' + project(d.fileName, d.textSpan.start)))
    probes.push({
      path: file.fileName,
      start: project(file.fileName, at),
      expected,
      length,
      existing,
      original: defs[0],
    })
  }
  // A shorthand expansion such as { old: next } intentionally separates the
  // property from its initializer. Compare unambiguous references here.
  for (const row of rows) {
    if (row.prefix || row.suffix) continue
    const file = program.getSourceFile(base + '/' + row.path)
    if (file) observe(file, row.start, next.length, false)
  }
  // The opposite capture is silent too. Renaming a local can steal a use of
  // an outer binding that was already spelled like the proposed identifier.
  let existing = 0
  for (const path of offsets.keys()) {
    const file = program.getSourceFile(path)
    if (!file || !file.text.includes(next)) continue
    const visit = (node: Node): void => {
      if (existing > MAX_EXISTING_NAMES) return
      if (isIdentifier(node) || isPrivateIdentifier(node)) {
        if (node.text === next && ++existing <= MAX_EXISTING_NAMES)
          observe(file, node.getStart(file), node.getWidth(file), true)
        return
      }
      node.forEachChild(visit)
    }
    file.forEachChild(visit)
  }
  return (preview: Program, warnings: string[]) => {
    const conflicts: RenameCheck['conflicts'] = []
    let rebound = 0,
      captured = 0
    for (const probe of probes) {
      const file = preview.getSourceFile(probe.path)
      if (!file) continue
      const actual = getDefinitionAndBoundSpan(preview, file, probe.start)?.definitions ?? []
      if (actual.some((d) => probe.expected.has(d.fileName + ':' + d.textSpan.start))) continue
      if (probe.existing) captured++
      else rebound++
      if (conflicts.length < 12) {
        const row = spot(file, probe.path.slice(base.length + 1), {
          start: probe.start,
          length: probe.length,
        })
        conflicts.push({
          row,
          existing: probe.existing,
          before: describe(program, probe.original),
          after: describe(preview, actual[0]),
        })
      }
    }
    if (rebound) warnings.push(rebound + ' 处可能指向其他声明或无法解析。')
    if (captured) warnings.push('原有的 ' + captured + ' 处同名用法可能被新声明遮蔽。')
    if (existing > MAX_EXISTING_NAMES)
      warnings.push('原有同名位置较多，仅核对了前 ' + MAX_EXISTING_NAMES + ' 处。')
    return conflicts
  }
}

function verify(
  env: Environment,
  name: string,
  rows: SymbolSpot[],
  input: NonNullable<Extract<SymbolQuery, { mode: 'rename' }>['verify']>,
): RenameCheck {
  const next = input.name
  const invalid = nameProblem(name, next)
  if (invalid) throw new Error(invalid)
  if (!identifierName(next.replace(/^#/, '')) || next === '#constructor')
    throw new Error('新名称是保留字或无效标识符，请换一个名称。')
  const selected = new Set(input.selected)
  const chosen = rows.filter((r) => selected.has(spotKey(r)))
  if (chosen.length !== selected.size) throw new Error('引用列表已变化，请重新查找。')
  const { base, program, diagnostic } = env
  const get = (path: string) => base + '/' + path
  const changes = renameFiles(chosen, next, (path) => program.getSourceFile(get(path))?.text)
  const warnings: string[] = []
  const issues: Issue[] = []
  if (rows.length > chosen.length)
    warnings.push('有 ' + (rows.length - chosen.length) + ' 处未选择，定义和使用位置可能不一致。')
  // Recheck only the touched source files and compare against their original
  // diagnostics. Do not let pre-existing unrelated errors block a local draft.
  const errors = (p: Program, path: string) => {
    const file = p.getSourceFile(path)
    if (!file) throw new Error('验证时未找到目标文件。')
    const syntax = p.getSyntacticDiagnostics(file)
    return (syntax.length ? syntax : p.getSemanticDiagnostics(file)).map(diagnostic)
  }
  const issueKey = (i: Issue) =>
    i.code + ' ' + i.message.replaceAll(next, '<标识符>').replaceAll(name, '<标识符>')
  const baseline = new Map<string, Map<string, number>>()
  for (const change of changes) {
    const path = get(change.path)
    const seen = new Map<string, number>()
    for (const issue of errors(program, path)) {
      const key = issueKey(issue)
      seen.set(key, (seen.get(key) ?? 0) + 1)
    }
    baseline.set(path, seen)
  }
  const compare = watchBindings(env, chosen, changes, next)
  const preview = env.project(changes)
  let added = 0
  for (const [path, seen] of baseline) {
    for (const issue of errors(preview, path)) {
      const key = issueKey(issue)
      const count = seen.get(key) ?? 0
      if (count) {
        seen.set(key, count - 1)
        continue
      }
      if (added++ < 10) issues.push(issue)
    }
  }
  if (added) warnings.push('所选文件出现 ' + added + ' 条新增诊断。请核对重名、作用域和未选位置。')
  const conflicts = compare(preview, warnings)
  return { warnings, issues, conflicts }
}

export function lookup(env: Environment, query: SymbolQuery): Symbols {
  const { program, file, editable, base } = env
  const pathOf = (name: string) => name.slice(base.length + 1)
  const count = program.getSourceFiles().filter((f) => editable(f.fileName) && supported(f.fileName)).length
  const notes: string[] = []
  const rows: SymbolSpot[] = []
  const answer: Symbols = { mode: query.mode, name: '', rows, count, notes, truncated: false }
  if (query.mode === 'project') {
    const result = symbolsInScope(env, query.search)
    if (result.truncated) notes.push('匹配较多，显示前 ' + MAX_SYMBOLS + ' 项。请继续输入名称。')
    return { ...answer, ...result, name: query.search }
  }
  let position: number
  if ('lookup' in query) {
    const resolution = identify(
      file,
      program,
      query.lookup,
      (line, column) => locate(file, line, column),
      query.mode === 'hover',
    )
    if ('matches' in resolution) {
      answer.name = query.lookup.symbol ?? ''
      answer.ambiguous = resolution.matches.length > 0
      answer.truncated = resolution.truncated
      answer.unbound = resolution.unbound
      for (const node of resolution.matches)
        rows.push(
          spot(file, pathOf(file.fileName), { start: node.getStart(file), length: node.getWidth(file) }),
        )
      notes.push(
        answer.ambiguous
          ? '存在同名或未能唯一解析的标识符。下列仅为候选位置，请指定 line 和 column 重查。'
          : '指定文件或行内没有此标识符。',
      )
      return answer
    }
    if (resolution.byName) notes.push('列号未命中，已按指定行和标识符名定位。')
    position = resolution.position
  } else position = locate(file, query.line, query.column)
  const token = getTouchingPropertyName(file, position)
  if (
    (query.mode === 'hover' || query.mode === 'implementation') &&
    ((!isIdentifier(token) && !isPrivateIdentifier(token)) ||
      position < token.getStart(file) ||
      position > token.end)
  )
    throw Error('此处没有相符标识符，请把光标放在名称上。')
  const raw = token.getText(file)
  answer.name = raw.slice(0, 180)
  const definition = getDefinitionAndBoundSpan(program, file, position)
  const seen = new Set<string>()
  const add = (name: string, span: TextSpan, extra: Partial<SymbolSpot>, limit: number) => {
    if (!editable(name)) return
    const source = program.getSourceFile(name)
    if (!source) return
    const id = name + ':' + span.start + ':' + span.length
    if (seen.has(id)) return
    seen.add(id)
    if (rows.length >= limit) {
      answer.truncated = true
      return
    }
    rows.push({ ...spot(source, pathOf(name), span), ...extra })
  }
  const order = (a: SymbolSpot, b: SymbolSpot) =>
    Number(b.path === pathOf(file.fileName)) - Number(a.path === pathOf(file.fileName)) ||
    a.path.localeCompare(b.path) ||
    a.start - b.start
  if (query.mode === 'hover') {
    const info = typeHint(program, file, token)
    const defs = definition?.definitions ?? []
    answer.unbound = !info && !defs.length
    if (info?.hover) {
      answer.hover = info.hover
      answer.kind = info.kind
      add(
        file.fileName,
        { start: token.getStart(file), length: token.getWidth(file) },
        { role: 'hover', kind: info.kind },
        1,
      )
    } else notes.push(info ? '部分类型信息可能含有敏感内容，已省略。' : '此位置没有可解析的类型说明。')
    for (const d of defs) add(d.fileName, d.textSpan, { kind: d.kind, role: 'definition' }, 8)
    if (answer.truncated) notes.push('声明位置较多，仅列出前面的结果。')
    if (info?.hover && rows.length === 1 && defs.length && !defs.some((d) => editable(d.fileName)))
      notes.push('此处使用内置或外部类型，项目内没有对应定义。')
    return answer
  }
  if (query.mode === 'implementation') {
    const collect = (at: SourceFile, pos: number) => {
      for (const impl of implementationsFor(program, at, pos) ?? []) {
        const name = impl.fileName
        if (!editable(name) || program.getSourceFile(name)?.isDeclarationFile) continue
        add(name, impl.textSpan, { kind: impl.kind, role: 'implementation' }, MAX_REFERENCES)
      }
    }
    collect(file, position)
    // A local import alias can have no implementations of its own. Follow
    // an unambiguous compiler-resolved declaration, never a text search.
    const defs = definition?.definitions ?? []
    if (!rows.length && defs.length === 1 && editable(defs[0].fileName)) {
      const target = program.getSourceFile(defs[0].fileName)
      const at = defs[0].textSpan.start
      if (target && (target !== file || at !== position)) {
        const name = getTokenAtPosition(target, at)
        if (isIdentifier(name) || isPrivateIdentifier(name)) collect(target, at)
      }
    }
    if (!rows.length) notes.push('未找到项目内可定位的实现。可查定义或引用，动态实现可能无法解析。')
    if (answer.truncated) notes.push('实现位置过多，仅列出前 ' + MAX_REFERENCES + ' 处。')
    rows.sort(order)
    return answer
  }
  if (query.mode === 'definition') {
    const defs = definition?.definitions ?? []
    for (const d of defs) add(d.fileName, d.textSpan, { kind: d.kind, role: 'definition' }, MAX_REFERENCES)
    answer.unbound = !defs.length && isIdentifier(token)
    if (!rows.length)
      notes.push(
        defs.length
          ? '定义在内置类型库或项目范围之外。'
          : '未找到项目内的定义。请将光标放在名称上，并检查依赖路径。',
      )
    rows.sort(order)
    return answer
  }
  if (query.mode === 'references') {
    const groups = referencesFor(program, file, position) ?? []
    for (const group of groups) {
      const d = group.definition
      add(
        d.fileName,
        d.textSpan,
        { kind: d.kind, role: d.kind === 'alias' ? 'alias' : 'definition' },
        MAX_REFERENCES,
      )
    }
    for (const group of groups)
      for (const r of group.references)
        add(
          r.fileName,
          r.textSpan,
          { role: r.isDefinition ? 'definition' : r.isWriteAccess ? 'write' : 'read' },
          MAX_REFERENCES,
        )
    if (answer.truncated) notes.push('结果超过 ' + MAX_REFERENCES + ' 处，仅显示前面的引用。')
    if (!rows.length) notes.push('未找到引用。请确认光标在可解析的名称上。')
    rows.sort(order)
    return answer
  }
  if (query.mode !== 'rename') throw new Error('未知的符号操作。')
  const info = getRenameInfo(program, file, position, {
    allowRenameOfImportPath: false,
    providePrefixAndSuffixTextForRename: true,
  })
  if (!info.canRename) throw new Error(info.localizedErrorMessage || '此处没有可重命名的符号。')
  if (
    info.fileToRename ||
    info.kind === 'string' ||
    (!isIdentifier(token) && !isPrivateIdentifier(token) && !isStringLiteralLike(token))
  )
    throw new Error('请把光标放在项目中的标识符上。此处不更改文件名或普通字符串。')
  const original = file.text.slice(info.triggerSpan.start, info.triggerSpan.start + info.triggerSpan.length)
  if (!original || original.length > 180) throw new Error('当前名称过长，无法安全重命名。')
  answer.name = original
  answer.kind = info.kind
  const isImport = (source: SourceFile, at: number) => {
    const parent = getTouchingPropertyName(source, at).parent
    return parent && (isImportSpecifier(parent) || isImportClause(parent) || isNamespaceImport(parent))
  }
  const unresolved =
    info.kind === 'alias' &&
    !(definition?.definitions ?? []).some((d) => {
      const source = program.getSourceFile(d.fileName)
      return editable(d.fileName) && source && !isImport(source, d.textSpan.start)
    })
  if (unresolved && token.parent && isImportSpecifier(token.parent) && token.parent.propertyName === token)
    throw new Error('当前导入的原名没有项目内定义。请在 as 后的本地别名上重命名。')
  if (
    !unresolved &&
    definition?.definitions?.length &&
    !definition.definitions.some((d) => editable(d.fileName))
  )
    throw new Error('该符号定义在项目范围外，请选择本地声明。')
  const scoped = renameFor(program, file, position, true) ?? []
  // The compiler also uses this preference for destructuring. Only request a
  // second traversal when it actually proposed splitting a module alias. For
  // a plain local binding, following its object's property would be wrong.
  const splitAlias = scoped.some(
    (entry) => entry.prefixText?.endsWith(' as ') || entry.suffixText?.startsWith(' as '),
  )
  const linked = unresolved || !splitAlias ? scoped : (renameFor(program, file, position, false) ?? [])
  const fingerprint = (hit: RenameLocation) =>
    [hit.fileName, hit.textSpan.start, hit.textSpan.length, hit.prefixText, hit.suffixText].join(':')
  if (linked !== scoped) {
    const linkedKeys = new Set(linked.map(fingerprint))
    answer.alternate =
      linked.length !== scoped.length || scoped.some((r) => !linkedKeys.has(fingerprint(r)))
  }
  answer.localOnly = unresolved
  const hits = query.keepAliases || unresolved ? scoped : linked
  if (unresolved) notes.push('当前导入没有可编辑的项目定义，仅调整本地别名。')
  if (hits.some((h) => !editable(h.fileName)))
    throw new Error('部分位置不属于可编辑的项目文件，无法重命名。')
  if (!hits.length) throw new Error('该符号没有可调整的项目位置。')
  for (const hit of hits) {
    if (hit.textSpan.length > 256) throw new Error('有一处名称过长，无法安全生成变更。')
    add(hit.fileName, hit.textSpan, { prefix: hit.prefixText, suffix: hit.suffixText }, MAX_RENAME)
  }
  if (answer.truncated)
    throw new Error('重命名位置超过 ' + MAX_RENAME.toLocaleString('zh-CN') + ' 处，请选择更局部的符号。')
  rows.sort(order)
  if (query.verify) answer.checked = verify(env, original, rows, query.verify)
  return answer
}
