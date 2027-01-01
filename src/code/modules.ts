import type { SourceFile } from './contracts'
import type { CodeWorkspace } from './workspace'
import { CompilerSession } from './compiler/client'
import type { AliasTable, ModuleCandidate } from './compiler/protocol'
import { relativeName, validateText } from './files'
import { scriptKind } from './isolated'

const maxFiles = 24
const maxChars = 160000
const extensions = ['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs', '.json']
const script = (path: string) => /\.[cm]?[jt]s$/i.test(path) && !/\.d\.[cm]?ts$/i.test(path)

export function resolveImport(request: string, from: string, available: Set<string>) {
  if (!/^\.{1,2}\//.test(request) || /[\\#?\p{Cc}]/u.test(request))
    throw Error(
      '「' +
        from +
        '」引用了 ' +
        request.slice(0, 140) +
        '。内置运行仅支持项目里的相对路径，不加载第三方包、系统模块或网络地址。',
    )
  const path = from.split('/').slice(0, -1)
  for (const part of request.split('/')) {
    if (part === '.') continue
    if (part === '..') {
      if (!path.length) throw Error('导入路径超出当前项目。')
      path.pop()
    } else if (part) path.push(part)
  }
  const base = path.join('/')
  if (base) relativeName(base)
  const variants = [base]
  if (/\.[cm]?js$/i.test(base)) variants.push(base.replace(/js$/i, 'ts'))
  if (base && !/\.(?:[cm]?[jt]s|json)$/i.test(base)) variants.push(...extensions.map((ext) => base + ext))
  variants.push(...extensions.map((ext) => (base ? base + '/' : '') + 'index' + ext))
  const selected = variants.find((name) => (script(name) || /\.json$/i.test(name)) && available.has(name))
  if (!selected)
    throw Error(
      '「' + from + '」没有找到可运行的本地依赖 ' + request + '。请检查大小写、相对路径和文件后缀。',
    )
  return relativeName(selected)
}

/** Only resolve explicit mappings supplied by this project's root config.
 * Never follow package manifests, absolute paths or inherited configs. */
export function resolveAlias(spec: string, table: AliasTable, available: Set<string>) {
  const root = table.root || '.'
  if (/^[\\/]|[:\\?#\p{Cc}]/u.test(root) || /^[.\\/]|[:\\?#\p{Cc}]/u.test(spec)) return
  const candidate =
    table.rules.find(([key]) => key === spec) ??
    table.rules
      .filter(([name]) => {
        if (!name.includes('*')) return false
        const [p, s] = name.split('*')
        return spec.startsWith(p) && spec.endsWith(s) && spec.length >= p.length + s.length
      })
      .sort(([a], [b]) => b.indexOf('*') - a.indexOf('*'))[0]
  if (!candidate) return
  const [key, values] = candidate
  const [start, end = ''] = key.split('*')
  const wildcard = spec.slice(start.length, spec.length - end.length)
  for (const value of values) {
    if (/^[\\/]|[:\\?#\p{Cc}]/u.test(value)) continue
    const item = value.replace('*', () => wildcard)
    try {
      return resolveImport('./' + root + '/' + item, 'tsconfig.json', available)
    } catch {
      /* Continue through explicit alternative targets only. */
    }
  }
}

type ReviewedSource = SourceFile & { draft: boolean; version?: string }
export interface LocalModule {
  entry: string
  units: string[]
  code: string
  preview: string
  /** In-memory review only. Includes a root alias map when one was read. */
  sources: ReviewedSource[]
  functions?: ModuleCandidate[]
}
interface Unit extends ReviewedSource {
  code: string
  imports: [string, string][]
}
function revision(value: SourceFile) {
  return 'version' in value && typeof value.version === 'string' ? value.version : undefined
}
function moduleCode(entry: string, units: Unit[]) {
  // Factories and the dependency map are sent as plain text to the same
  // isolated worker as a single script. No node loader or host API is exposed.
  const table = units
    .map(
      (unit) =>
        '[' +
        JSON.stringify(unit.path) +
        ',[new Map(' +
        JSON.stringify(unit.imports) +
        '),' +
        (unit.path === entry ? 'async ' : '') +
        'function(module,exports,require){\n' +
        unit.code +
        '\n}]]',
    )
    .join(',\n')
  return [
    'const table=new Map([' + table + ']);',
    'const cache=new Map();',
    'function runModule(name,main=false){',
    ' if(cache.has(name))return cache.get(name).exports;',
    ' const pair=table.get(name); if(!pair)throw new Error("未找到本机模块");',
    ' const [edges,execute]=pair,record={exports:{}};cache.set(name,record);',
    ' const read=path=>{if(!edges.has(path))throw new Error("没有准备这项本地依赖 "+path);return runModule(edges.get(path))};',
    ' try{const value=execute.call(record.exports,record,record.exports,read);return main?value:record.exports}',
    ' catch(error){cache.delete(name);throw new Error(name+" · "+String(error?.message??error))}',
    '}',
    'try{await runModule(' +
      JSON.stringify(entry) +
      ',true)}catch(error){throw String(error?.message??error)}',
  ].join('\n')
}

/** Read the evaluated entry from the same CommonJS table in a fresh,
 * isolated ES module. Never evaluate it in the application document. */
export function exportModule(bundle: LocalModule) {
  return bundle.code + '\nexport default cache.get(' + JSON.stringify(bundle.entry) + ').exports;\n'
}

/** Discover only static dependencies. A subsequent approval always runs this
 * in-memory snapshot; it never resolves other files at execution time. */
export async function prepareModules(
  workspace: CodeWorkspace,
  entry: SourceFile,
  lease: string,
  signal: AbortSignal,
  fromAgent = false,
): Promise<LocalModule> {
  const current = () => {
    signal.throwIfAborted()
    workspace.assertCurrent(lease)
    if (workspace.getState().opening || workspace.getState().writing || workspace.getState().running)
      throw Error('请等当前项目操作完成后再试。')
  }
  current()
  const root = relativeName(entry.path)
  if (!script(root)) throw Error('请用 JS 或 TS 文件作为模块入口。')
  const state = workspace.getState()
  const available = new Set(state.files.map((f) => f.path))
  if (!fromAgent) for (const t of state.tabs) available.add(t.path)
  available.add(root)
  const compiler = new CompilerSession()
  const config = ['tsconfig.json', 'jsconfig.json'].find((name) => available.has(name))
  let aliases: AliasTable | undefined
  let configuration: LocalModule['sources'][number] | undefined
  const mapped: string[] = []
  async function resolve(spec: string, from: string) {
    if (config && !spec.startsWith('.')) {
      if (!aliases) {
        current()
        if (fromAgent && workspace.isDirty(config)) throw Error('请先保存 ' + config + ' 再运行模块。')
        const tab = !fromAgent ? state.tabs.find((t) => t.path === config) : undefined
        const currentConfig = tab ?? (await workspace.read(config, lease))
        const text = currentConfig.text
        if (text.length > 64000) throw Error('编译配置过大，请使用明确的相对路径。')
        current()
        configuration = {
          path: config,
          text,
          version: tab?.base?.version ?? revision(currentConfig),
          draft: !!tab && (!tab.base || tab.text !== tab.base.text),
        }
        aliases = await compiler.aliases({ path: config, text }, signal)
      }
      const found = resolveAlias(spec, aliases, available)
      if (found) {
        mapped.push(spec + ' → ' + found)
        return found
      }
    }
    return resolveImport(spec, from, available)
  }
  const all = new Map<string, Unit>()
  let functions: ModuleCandidate[] | undefined
  let total = 0
  async function load(name: string) {
    current()
    if (all.has(name)) return
    if (all.size >= maxFiles) throw Error('本次导入超过 24 个本地文件，请改用较小的入口。')
    if (fromAgent && workspace.isDirty(name)) throw Error(name + ' 有尚未保存的编辑器内容，请先保存。')
    const tab = !fromAgent ? state.tabs.find((t) => t.path === name) : undefined
    const value = name === root ? entry : (tab ?? (await workspace.read(name, lease)))
    current()
    if (value.path !== name) throw Error('导入时文件位置已改变。请重新运行。')
    validateText(value.text)
    total += value.text.length
    if (total > maxChars) throw Error('入口和依赖合计超过 160,000 字符，请缩小运行范围。')
    const source = { path: name, text: value.text }
    const unit: Unit = {
      ...source,
      version: tab?.base?.version ?? revision(value),
      code: '',
      imports: [],
      draft: !!tab && (!tab.base || tab.text !== tab.base.text),
    }
    all.set(name, unit)
    if (/\.json$/i.test(name)) {
      const raw = source.text.replace(/^\uFEFF/, '')
      try {
        JSON.parse(raw)
      } catch {
        throw Error('请核对 ' + name + ' 的 JSON 语法。')
      }
      unit.code = 'module.exports=JSON.parse(' + JSON.stringify(raw) + ')'
      return
    }
    let result
    try {
      result = await compiler.module(source, signal, !fromAgent && name === root)
      if (!fromAgent && name === root) functions = result.functions
    } catch (e) {
      signal.throwIfAborted()
      throw Error(name + ' · ' + (e instanceof Error ? e.message : '未能编译本地模块。'))
    }
    current()
    unit.code = result.code
    for (const spec of result.imports) {
      const to = await resolve(spec, name)
      unit.imports.push([spec, to])
      await load(to)
    }
  }
  try {
    await load(root)
    current()
    const modules = [...all.values()]
    for (const file of modules) {
      if (fromAgent && workspace.isDirty(file.path)) throw Error(file.path + ' 在准备期间有了新草稿。')
    }
    const units = modules.map((m) => m.path)
    const sources: ReviewedSource[] = modules.map(({ path, text, draft, version }) => ({
      path,
      text,
      draft,
      version,
    }))
    if (configuration && !all.has(configuration.path)) sources.push(configuration)
    const rows = modules.map(
      (m, i) =>
        '【' +
        (i ? '依赖' : '入口') +
        ' · ' +
        m.path +
        (m.draft ? ' · 未保存的草稿' : '') +
        '】\n' +
        m.text,
    )
    return {
      entry: root,
      units,
      sources,
      ...(functions?.length && { functions }),
      code: moduleCode(root, modules),
      preview:
        '使用内置 ' +
        (scriptKind(root) === 'typescript' ? 'TypeScript' : 'JavaScript') +
        ' 运行器。仅执行以下 ' +
        units.length +
        ' 个文件的快照。不会联网、保存文件或访问其他项目内容。\n\n' +
        (mapped.length
          ? '来自 ' + config + ' 的路径映射\n' + [...new Set(mapped)].join('\n') + '\n\n'
          : '') +
        rows.join('\n\n'),
    }
  } finally {
    compiler.dispose()
  }
}
