import type { SourceFile } from '../contracts'
import type { Task, Reply, Scope } from './protocol'
import type { ProjectSources } from './project'

export class CompilerSession {
  #worker?: Worker
  #ready = new Map<string, string>()
  #active?: string
  #cancel?: () => void
  #timer?: ReturnType<typeof setTimeout>

  #invoke(task: Task, signal: AbortSignal): Promise<Reply> {
    signal.throwIfAborted()
    if (this.#cancel) throw new Error('上次类型检查仍在进行，请先结束检查。')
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
      }
      const failed = (reason: unknown) => {
        finish()
        this.dispose()
        reject(reason)
      }
      const cancel = () => failed(signal.reason ?? new DOMException('已停止检查', 'AbortError'))
      const deadline = setTimeout(
        () => failed(new DOMException('检查超过 30 秒，请缩小检查范围。', 'TimeoutError')),
        30_000,
      )
      this.#cancel = cancel
      signal.addEventListener('abort', cancel, { once: true })
      worker.onerror = (event) => failed(new Error(event.message || '无法启动内置 TypeScript 检查器。'))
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
      worker.postMessage(task)
    })
  }

  async check(input: ProjectSources, active: string, scope: Scope, signal: AbortSignal) {
    if (scope === 'file' && this.#active === active) await input.load([...this.#ready.keys()])
    // Ask the compiler which real project files resolve imports. This handles paths,
    // extension substitutions and barrel exports without guessing from regular expressions.
    for (let depth = 0; depth <= 24; depth++) {
      const next = new Map(input.sources.map((file) => [file.path, file.text]))
      const changed = input.sources.filter((file) => this.#ready.get(file.path) !== file.text)
      const removed = [...this.#ready.keys()].filter((path) => !next.has(path))
      const available = depth < 24 ? [...input.available] : []
      const result = await this.#invoke(
        { kind: 'inspect', scope, active, changed, removed, available },
        signal,
      )
      this.#ready = next
      if (result.kind === 'imports') {
        await input.load(result.paths)
        if (depth === 23) input.notes.push('依赖层级过深，请切换到项目检查。')
        continue
      }
      if (result.kind !== 'report') throw new Error('未收到检查结果。')
      this.#active = scope === 'file' ? active : undefined
      return { ...result.findings, notes: [...input.notes, ...result.findings.notes] }
    }
    throw new Error('请切换到项目检查。')
  }
  async transpile(source: SourceFile, signal: AbortSignal) {
    const result = await this.#invoke({ kind: 'transpile', source }, signal)
    if (result.kind !== 'script') throw new Error('未能生成 JavaScript。')
    return result.source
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
