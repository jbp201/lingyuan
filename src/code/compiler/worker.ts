import {
  ScriptTarget,
  compilerOptions,
  createProgram,
  createSourceFile,
  isCallExpression,
  isStringLiteralLike,
  isIdentifier,
  flattenDiagnosticMessageText,
  libraryFiles,
  parseConfigFileTextToJson,
} from 'virtual:lingyuan-compiler'
import type {
  CompilerHost,
  Diagnostic,
  Program,
  SignatureDeclaration,
  SourceFile as Ast,
  Node,
  StringLiteralLike,
} from 'typescript-browser'
import type { Issue } from '../syntax'
import { supported, type Reply, type Task, type ModuleCandidate } from './protocol'
import { editorPosition, lookup, outline } from './symbols'

const base = '/workspace'
const filename = (path: string) => base + '/' + path
const builtins = new Map(Object.entries(libraryFiles).map(([path, text]) => ['/lib/' + path, text]))
const sources = new Map<string, string>()
const cache = new Map<string, Ast>()
let previous: Program | undefined
let inventory = ''

function host(
  input: Map<string, string>,
  trees: Map<string, Ast>,
  available = new Set<string>(),
  missing = new Set<string>(),
): CompilerHost {
  const text = (name: string) => input.get(name) ?? builtins.get(name)
  return {
    fileExists: (name) => input.has(name) || builtins.has(name) || available.has(name),
    readFile: text,
    getSourceFile(name, level) {
      const source = text(name)
      if (source === undefined) {
        if (available.has(name)) missing.add(name.slice(base.length + 1))
        return
      }
      const retained = trees.get(name)
      if (retained?.text === source) return retained
      const tree = createSourceFile(name, source, level, true)
      trees.set(name, tree)
      return tree
    },
    getDefaultLibFileName: () => '/lib/lib.es2022.d.ts',
    getCurrentDirectory: () => base,
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    writeFile: () => {},
  }
}

function diagnostic(issue: Diagnostic): Issue {
  const file = issue.file
  const at = issue.start ?? 0
  const place = file ? editorPosition(file, at) : undefined
  const path = file?.fileName.slice(base.length + 1)
  const term = file?.text.slice(at, at + (issue.length ?? 0)).replace(/^['"]|['"]$/g, '') ?? ''
  const external =
    ([2307, 2792, 7016].includes(issue.code) && !term.startsWith('.')) ||
    [2580, 2591, 2875, 7026].includes(issue.code)
  return {
    line: (place?.line ?? 0) + 1,
    column: (place?.character ?? 0) + 1,
    path,
    code: issue.code,
    severity: external ? 'dependency' : 'error',
    message:
      (external ? '未载入外部类型 · ' : '') +
      flattenDiagnosticMessageText(issue.messageText, '\n').slice(0, 750),
  }
}
function settings(notes: string[]) {
  const config = sources.get(filename('tsconfig.json')) ?? sources.get(filename('jsconfig.json'))
  const values: Record<string, unknown> = {}
  if (config) {
    const info = parseConfigFileTextToJson('tsconfig.json', config)
    if (info.error) notes.push('根目录编译配置不能解析，已按内置选项检查。')
    const opts = info.config?.compilerOptions ?? {}
    for (const option of [
      'strict',
      'strictNullChecks',
      'noImplicitAny',
      'noUncheckedIndexedAccess',
      'exactOptionalPropertyTypes',
      'noUnusedLocals',
      'noUnusedParameters',
    ]) {
      if (typeof opts[option] === 'boolean') values[option] = opts[option]
    }
    if (typeof opts.baseUrl === 'string') values.baseUrl = opts.baseUrl
    if (opts.paths !== undefined) {
      const map = !!opts.paths && typeof opts.paths === 'object' && !Array.isArray(opts.paths)
      const entries = map ? Object.entries(opts.paths) : []
      const valid = entries.filter(
        ([, paths]) =>
          Array.isArray(paths) && paths.length && paths.every((path) => typeof path === 'string'),
      )
      if (!map || valid.length !== entries.length) notes.push('部分路径映射无法解析。')
      if (valid.length) {
        values.paths = Object.fromEntries(valid)
        values.baseUrl ??= '.'
      }
    }
    if (info.config?.extends || info.config?.references) notes.push('未展开继承配置或项目引用。')
  }
  const errors: Diagnostic[] = []
  const options = compilerOptions(
    {
      target: 'es2022',
      module: 'esnext',
      moduleResolution: 'bundler',
      allowJs: true,
      checkJs: true,
      jsx: 'preserve',
      skipLibCheck: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      lib: ['es2022', 'dom', 'dom.iterable'],
      ...values,
    },
    base,
    errors,
  )
  if (errors.length) notes.push('部分项目编译选项不兼容，已按可用设置检查。')
  return options
}
function inspect(task: Extract<Task, { kind: 'inspect' }>): Reply {
  const paths = task.available.join('\n')
  if (paths !== inventory) previous = undefined
  inventory = paths
  for (const path of task.removed) {
    previous = undefined
    sources.delete(filename(path))
    cache.delete(filename(path))
  }
  for (const file of task.changed) {
    const path = filename(file.path)
    if (!sources.has(path) || file.path.endsWith('config.json')) previous = undefined
    sources.set(path, file.text)
    cache.delete(path)
  }
  const active = filename(task.active)
  const roots = task.scope === 'file' ? [active] : [...sources.keys()].filter(supported)
  if (!roots.length || !sources.has(active)) throw new Error('检查范围中没有可用的 JS 或 TS 源文件。')
  const notes: string[] = []
  const options = settings(notes)
  const missing = new Set<string>()
  const available = new Set(task.available.map(filename))
  const ambient =
    task.scope === 'file'
      ? [...sources.keys()].filter((name) => name !== active && /\.d\.[mc]?ts$/i.test(name))
      : []
  const program = createProgram(
    [...roots, ...ambient],
    options,
    host(sources, cache, available, missing),
    previous,
  )
  if (missing.size) {
    previous = undefined
    return { kind: 'imports', paths: [...missing] }
  }
  previous = program
  if (task.probe) return { kind: 'resolved' }
  if (task.query) {
    const file = program.getSourceFile(active)
    if (!file) return { kind: 'unavailable', reason: '当前文件尚未载入，请重新打开。' }
    try {
      const result = lookup(
        {
          base,
          file,
          program,
          diagnostic,
          editable: (name) => name.startsWith(base + '/') && sources.has(name) && supported(name),
          project(changes) {
            // Validate against an isolated overlay. Neither the live source map
            // nor the previous Program's syntax cache receives proposed edits.
            const edited = new Map(sources)
            const trees = new Map(cache)
            for (const change of changes) {
              const name = filename(change.path)
              edited.set(name, change.text)
              trees.delete(name)
            }
            return createProgram([...roots, ...ambient], options, host(edited, trees), program)
          },
        },
        task.query,
      )
      result.limitedConfig = !!notes.length
      result.notes.unshift(...notes)
      return { kind: 'symbols', result }
    } catch (error) {
      return { kind: 'unavailable', reason: error instanceof Error ? error.message : '无法解析该符号。' }
    }
  }
  const issues: Issue[] = []
  let truncated = false
  let count = 0
  for (const name of roots) {
    const file = program.getSourceFile(name)
    if (!file) continue
    count++
    const syntax = program.getSyntacticDiagnostics(file)
    const diagnostics = syntax.length ? syntax : program.getSemanticDiagnostics(file)
    for (const value of diagnostics) {
      if (issues.length >= 100) {
        truncated = true
        break
      }
      issues.push(diagnostic(value))
    }
    if (truncated) break
  }
  issues.sort((a, b) => Number(a.severity === 'dependency') - Number(b.severity === 'dependency'))
  notes.push('内置 ES2022 与 DOM 类型，未加载 node_modules。')
  return { kind: 'report', findings: { issues, count, notes, truncated } }
}

// Suggestions are advisory and only requested for the manual entry.
// Use the already loaded, noResolve program. Do not follow aliases to new
// files, serialize parameter defaults, or evaluate module initializers.
function candidates(program: Program, path: string): ModuleCandidate[] {
  const names: ModuleCandidate[] = []
  try {
    const file = program.getSourceFile(path)
    if (!file) return names
    const checker = program.getTypeChecker()
    const symbol = checker.getSymbolAtLocation(file)
    if (!symbol) return names
    const implemented = (node: Node | undefined): node is SignatureDeclaration =>
      !!node &&
      node.getSourceFile() === file &&
      'parameters' in node &&
      'body' in node &&
      !!node.body &&
      !('asteriskToken' in node && node.asteriskToken)
    for (const entry of checker.getExportsOfModule(symbol).slice(0, 80)) {
      if (names.length >= 24) break
      const name = entry.getName()
      if (
        name.length > 80 ||
        !/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name) ||
        ['default', '__esModule', 'constructor', 'prototype', '__proto__'].includes(name)
      )
        continue
      const direct = entry.declarations
        ?.map((d) => ('initializer' in d ? (d.initializer as Node) : d))
        .find(implemented)
      const fn =
        direct ??
        checker
          .getTypeOfSymbolAtLocation(entry, file)
          .getCallSignatures()
          .slice(0, 6)
          .map((s) => s.declaration)
          .find(implemented)
      if (!implemented(fn)) continue
      const args: string[] = []
      for (const p of fn.parameters) {
        if (args.length >= 6) {
          args.push('…')
          break
        }
        if (isIdentifier(p.name) && p.name.text === 'this') continue
        const text = isIdentifier(p.name) && p.name.text.length <= 24 ? p.name.text : '…'
        args.push((p.dotDotDotToken ? '...' : '') + text + (p.questionToken || p.initializer ? '?' : ''))
      }
      names.push({ name, parameters: args.join(', ') })
    }
  } catch {
    // Unsupported shapes must never suppress a successful transpilation.
  }
  return names
}

function transpile(task: Extract<Task, { kind: 'transpile' }>): Reply {
  // Use a neutral virtual name for an isolated unit. .mjs and .mts would
  // otherwise force native ESM despite our CommonJS target.
  const path = filename(
    task.module ? (/\.[cm]?ts$/i.test(task.source.path) ? 'unit.ts' : 'unit.js') : task.source.path,
  )
  const options = compilerOptions(
    {
      target: 'es2022',
      module: 'commonjs',
      ...(task.module ? { allowJs: true, outDir: '/out', noCheck: true } : {}),
      noLib: true,
      noResolve: true,
      types: [],
      isolatedModules: true,
      esModuleInterop: true,
      sourceMap: false,
      removeComments: false,
    },
    base,
    [],
  )
  const files = new Map([[path, task.source.text]])
  const program = createProgram([path], options, host(files, new Map()))
  const problem = program.getSyntacticDiagnostics()[0]
  if (problem) {
    const issue = diagnostic(problem)
    throw new Error('第 ' + issue.line + ' 行，第 ' + issue.column + ' 列 · ' + issue.message)
  }
  let output: string | undefined
  const result = program.emit(undefined, (file, text) => {
    if (/\.[cm]?js$/.test(file)) output = text
  })
  if (output === undefined || result.emitSkipped)
    throw new Error('未能转译当前脚本。请检查语法，或改用项目构建。')
  if (task.module) {
    const code = output.replace(/^#![^\r\n]*/, '')
    // Inspect emitted calls so erased TypeScript type imports and comments
    // never cause a read of another project file.
    const tree = createSourceFile('module.js', code, ScriptTarget.ESNext, true)
    const imports = new Set<string>()
    const visit = (node: Node) => {
      if (isCallExpression(node) && isIdentifier(node.expression) && node.expression.text === 'require') {
        const arg = node.arguments[0]
        if (!arg || node.arguments.length !== 1 || !isStringLiteralLike(arg))
          throw Error('运行本地模块时，导入路径必须是固定的相对路径。')
        imports.add((arg as StringLiteralLike).text)
      }
      node.forEachChild(visit)
    }
    tree.forEachChild(visit)
    return {
      kind: 'script',
      source: code,
      imports: [...imports],
      ...(task.suggest && { functions: candidates(program, path) }),
    }
  }
  return {
    kind: 'script',
    source: [
      'const __localModule = {exports:{}}',
      'await (async function (exports, module, require) {',
      output,
      '})(__localModule.exports,__localModule,(name)=>{throw new Error("隔离脚本不能加载其他文件或包 "+name)})',
    ].join('\n'),
  }
}

self.onmessage = (event: MessageEvent<Task>) => {
  let reply: Reply
  try {
    const task = event.data
    if (task.kind === 'aliases') {
      const info = parseConfigFileTextToJson(task.source.path, task.source.text)
      if (info.error) throw Error('请检查 ' + task.source.path + ' 文件格式。')
      const options = info.config?.compilerOptions ?? {}
      const paths = options.paths
      const rules: [string, string[]][] = []
      if (paths && typeof paths === 'object' && !Array.isArray(paths)) {
        for (const [key, targets] of Object.entries(paths)) {
          if (
            Array.isArray(targets) &&
            targets.every((t) => typeof t === 'string') &&
            key.split('*').length <= 2
          )
            rules.push([key, targets])
        }
      }
      reply = {
        kind: 'aliases',
        table: { root: typeof options.baseUrl === 'string' ? options.baseUrl : '.', rules },
      }
    } else if (task.kind === 'outline') {
      const name = filename(task.source.path)
      const saved = cache.get(name)
      const file =
        saved?.text === task.source.text
          ? saved
          : createSourceFile(name, task.source.text, ScriptTarget.ESNext, true)
      reply = { kind: 'symbols', result: outline(file, task.source.path) }
    } else reply = task.kind === 'inspect' ? inspect(task) : transpile(task)
  } catch (error) {
    reply = { kind: 'failure', reason: error instanceof Error ? error.message : '编译器运行失败。' }
  }
  self.postMessage(reply)
}
