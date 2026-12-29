import type { CommandResult, SourceFile } from './contracts'
import type { PythonRequest, RunInput, RunSummary } from '../python/contracts'

export type ScriptKind = 'javascript' | 'typescript' | 'python'
export const scriptNames: Record<ScriptKind, string> = {
  javascript: 'JS',
  typescript: 'TS',
  python: 'Python',
}
export function scriptKind(path: string): ScriptKind | undefined {
  if (/\.py$/i.test(path)) return 'python'
  if (/\.[mc]?js$/i.test(path)) return 'javascript'
  if (/\.[mc]?ts$/i.test(path) && !/\.d\.[mc]?ts$/i.test(path)) return 'typescript'
}
export const forPython = (path: string) => /\.(?:py|ipynb|csv|tsv)$/i.test(path)

export function pythonDraft(file: SourceFile): PythonRequest {
  const id = crypto.randomUUID()
  const name = file.path.split('/').at(-1)!
  if (/\.py$/i.test(name)) return { id, title: name.slice(0, -3), code: file.text }
  return { id, files: [{ name, bytes: new TextEncoder().encode(file.text) }] }
}

function describe(result: RunSummary, project = false) {
  const lines = []
  for (const view of result.output) {
    if (view.type === 'figure') {
      lines.push(
        '图表《' + view.title + '》 · ' + view.series.length + ' 组，' + view.labels.length + ' 项',
      )
    } else {
      lines.push('表格《' + view.title + '》 · ' + view.total + ' 行', view.columns.join('\t'))
      for (const row of view.rows.slice(0, 15)) lines.push(row.map((value) => value ?? '').join('\t'))
      if (view.total > 15) lines.push('… 仅显示前 15 行')
    }
  }
  if (result.files.length) lines.push('临时输出 · ' + result.files.map((file) => file.name).join('、'))
  if (lines.length)
    lines.push(
      project
        ? '在「本机结果」中查看图表或另存文件。切换项目或生成新结果前请先另存。'
        : '可在 Python 工作室打开此脚本，重新运行后查看图表或保存文件。',
    )
  if (result.error) {
    const message = result.error.message
    const marker = project ? message.indexOf('【项目错误】') : -1
    lines.push(marker < 0 ? message : message.slice(marker))
  }
  return lines.length ? lines.join('\n') + '\n' : ''
}

export async function runIsolated(
  source: SourceFile,
  requestId: string,
  signal: AbortSignal,
  write: (text: string) => void,
  project?: { input: RunInput; receive: (data: RunSummary) => void },
): Promise<CommandResult> {
  const started = Date.now()
  let output = '',
    truncated = false
  function append(text: string) {
    const allowed = 128000 - output.length
    if (text.length > allowed) truncated = true
    const next = text.slice(0, allowed)
    output += next
    if (next) write(next)
  }
  function done(status: CommandResult['status']): CommandResult {
    return {
      requestId,
      status,
      durationMs: Date.now() - started,
      output,
      truncated,
      exitCode: status === 'finished' ? 0 : status === 'failed' ? 1 : null,
    }
  }
  try {
    signal.throwIfAborted()
    const kind = scriptKind(source.path)
    if (!kind) throw new Error('请打开可独立运行的 JS、TS 或 Python 脚本。')
    if (kind === 'python') {
      const { runPython } = await import('../python/runner')
      const summary = await runPython(
        project?.input ?? {
          source: source.text,
          filename: source.path.split('/').at(-1)!,
          params: {},
          stdin: '',
          datasets: [],
        },
        signal,
        (event) => {
          if (event.stage) append('· ' + event.stage + '\n')
          if (event.stdout) append(event.stdout)
          if (event.stderr) append(event.stderr)
        },
      )
      project?.receive(summary)
      append(describe(summary, !!project))
      return done(summary.error ? 'failed' : 'finished')
    }
    const script =
      kind === 'typescript'
        ? await (await import('./compiler/client')).transpile(source, signal)
        : source.text
    const { runJavaScript } = await import('./preview')
    return await runJavaScript(script, requestId, signal, write)
  } catch (error) {
    if (signal.aborted) return done('cancelled')
    append((error instanceof Error ? error.message : '未能运行脚本。') + '\n')
    return done(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'failed')
  }
}
