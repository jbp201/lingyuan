import type { SourceFile } from '../contracts'
import { validateText } from '../files'
import type { Task, Reply, Scope, SymbolQuery, Symbols } from './protocol'
import { followImports } from './protocol'
import type { ProjectSources } from './project'

export class CompilerSession {
  #worker?: Worker
  #ready = new Map<string, string>()
  #active?: string
  #cancel?: () => void
  #timer?: ReturnType<typeof setTimeout>
  get busy() {
    return !!this.#cancel
  }

  #invoke(task: Task, signal: AbortSignal): Promise<Reply> {
    signal.throwIfAborted()
    if (this.#cancel) throw new Error('上次代码分析仍在进行，请先结束分析。')
    clearTimeout(this.#timer)
    const worker = (this.#worker ??= new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
      name: 'Lingyuan TypeScript',
    }))
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(deadline)
        signal.removeEventListener('abort', cancel)
        this.#cancel = undefined
        worker.onerror = null
        worker.onmessage = null
        worker.onmessageerror = null
      }
      const failed = (reason: unknown) => {
        finish()
        this.dispose()
        reject(reason)
      }
      const cancel = () => failed(signal.reason ?? new DOMException('已停止检查', 'AbortError'))
      const deadline = setTimeout(
        () => failed(new DOMException('代码分析超过 30 秒，请缩小范围。', 'TimeoutError')),
        30_000,
      )
      this.#cancel = cancel
      signal.addEventListener('abort', cancel, { once: true })
      worker.onerror = (event) => failed(new Error(event.message || '无法启动内置 TypeScript 检查器。'))
      worker.onmessageerror = () => failed(new Error('无法读取编译器回复，请重新分析。'))
      worker.onmessage = ({ data }: { data: Reply }) => {
        if (data.kind === 'failure') {
          failed(new Error(data.reason))
          return
        }
        finish()
        this.#timer = setTimeout(
          () => this.dispose(),
          matchMedia('(pointer: coarse)').matches ? 20000 : 60000,
        )
        resolve(data)
      }
      try {
        worker.postMessage(task)
      } catch (error) {
        failed(error)
      }
    })
  }

  async #analyze(
    input: ProjectSources,
    active: string,
    scope: Scope,
    signal: AbortSignal,
    query?: SymbolQuery,
  ) {
    if (!input.resolving && scope === 'file' && this.#active === active)
      await input.load([...this.#ready.keys()])
    // Ask the compiler which real project files resolve imports. This handles paths,
    // extension substitutions and barrel exports without guessing from regular expressions.
    for (let depth = 0; depth <= 24; depth++) {
      if (depth === 24) await input.fill()
      const probe = input.resolving
      const next = new Map(input.sources.map((file) => [file.path, file.text]))
      const changed = input.sources.filter((file) => this.#ready.get(file.path) !== file.text)
      const removed = [...this.#ready.keys()].filter((path) => !next.has(path))
      const available = depth < 24 ? [...input.available] : []
      const result = await this.#invoke(
        {
          kind: 'inspect',
          scope: probe ? 'file' : scope,
          active,
          changed,
          removed,
          available,
          probe,
          query,
        },
        signal,
      )
      this.#ready = next
      if (result.kind === 'resolved') {
        await input.fill()
        continue
      }
      if (result.kind === 'imports') {
        await input.load(result.paths)
        if (depth === 23) input.notes.push('依赖层级超过 24 层，可能缺少深层依赖。')
        continue
      }
      this.#active = scope === 'file' ? active : undefined
      return result
    }
    throw new Error('请切换到项目检查。')
  }
  async check(input: ProjectSources, active: string, scope: Scope, signal: AbortSignal) {
    const result = await this.#analyze(input, active, scope, signal)
    if (result.kind !== 'report') throw new Error('未收到检查结果。')
    return { ...result.findings, notes: [...input.notes, ...result.findings.notes] }
  }
  async outline(source: SourceFile, signal: AbortSignal): Promise<Symbols> {
    validateText(source.text)
    const reply = await this.#invoke(
      { kind: 'outline', source: { path: source.path, text: source.text } },
      signal,
    )
    if (reply.kind === 'unavailable') throw new Error(reply.reason)
    if (reply.kind !== 'symbols') throw new Error('未能读取文件大纲。')
    return reply.result
  }
  async symbols(
    input: ProjectSources,
    active: string,
    query: SymbolQuery,
    signal: AbortSignal,
  ): Promise<Symbols> {
    const scope = followImports(query.mode) && input.available.size ? 'file' : 'project'
    let result = await this.#analyze(input, active, scope, signal, query)
    // Two script tags can share a global without either file importing the
    // other. First try the cheap import graph, then the bounded project.
    if (
      scope === 'file' &&
      result.kind === 'symbols' &&
      result.result.unbound &&
      input.total > result.result.count
    ) {
      await input.load([...input.available])
      result = await this.#analyze(input, active, 'project', signal, query)
    }
    if (result.kind === 'unavailable') throw new Error(result.reason)
    if (result.kind !== 'symbols') throw new Error('未收到符号分析结果。')
    return { ...result.result, notes: [...input.notes, ...result.result.notes] }
  }
  async transpile(source: SourceFile, signal: AbortSignal) {
    const result = await this.#invoke({ kind: 'transpile', source }, signal)
    if (result.kind !== 'script') throw new Error('未能生成 JavaScript。')
    return result.source
  }
  async aliases(source: SourceFile, signal: AbortSignal) {
    const result = await this.#invoke({ kind: 'aliases', source }, signal)
    if (result.kind !== 'aliases') throw Error('未能读取目录内的路径映射。')
    return result.table
  }
  async module(source: SourceFile, signal: AbortSignal, suggest = false) {
    validateText(source.text)
    const result = await this.#invoke({ kind: 'transpile', source, module: true, suggest }, signal)
    if (result.kind !== 'script' || !result.imports) throw Error('未能分析本机脚本依赖。')
    return { code: result.source, imports: result.imports, functions: result.functions }
  }
  dispose() {
    clearTimeout(this.#timer)
    if (this.#cancel) {
      this.#cancel()
      return
    }
    this.#worker?.terminate()
    this.#worker = undefined
    this.#active = undefined
    this.#ready.clear()
  }
}

export async function transpile(source: SourceFile, signal: AbortSignal) {
  const compiler = new CompilerSession()
  try {
    return await compiler.transpile(source, signal)
  } finally {
    compiler.dispose()
  }
}
