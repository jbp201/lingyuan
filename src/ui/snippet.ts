import type { ScriptKind } from '../code/isolated'
import type { CommandResult } from '../code/contracts'
import type { RunSummary } from '../python/contracts'

export type Snippet = { kind: ScriptKind; text: string }
export type SnippetRun = { result: CommandResult; data?: RunSummary; source: string; stdin: string }

const scriptLanguages: Record<string, ScriptKind> = {
  js: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  python: 'python',
  py: 'python',
  python3: 'python',
}
export const snippetPath = (kind: ScriptKind) =>
  '对话片段.' + { python: 'py', javascript: 'js', typescript: 'ts' }[kind]

/** Offer a manual run only for an explicitly labelled, closed Markdown fence. */
export function languageOf(language: string, original: string): ScriptKind | undefined {
  const tag = language.toLowerCase()
  if (!Object.hasOwn(scriptLanguages, tag)) return
  const begin = /^[ \t]*(`{3,}|~{3,})[^\n]*\n/.exec(original)
  const end = /\n[ \t]*(`{3,}|~{3,})[ \t\r\n]*$/.exec(original)
  if (
    !begin ||
    !end ||
    end.index < begin[0].length ||
    begin[1][0] !== end[1][0] ||
    begin[1].length > end[1].length
  )
    return
  return scriptLanguages[tag]
}

export async function evaluateSnippet(
  { kind, text }: Snippet,
  stdin: string,
  signal: AbortSignal,
  stage: (label: string) => void,
): Promise<SnippetRun> {
  if (!text.trim() || text.length > 120000) throw Error('请使用 1 至 120,000 字符的单个脚本。')
  const requestId = crypto.randomUUID()
  const started = performance.now()
  const filename = snippetPath(kind)
  if (kind !== 'python') {
    const { runIsolated } = await import('../code/isolated')
    signal.throwIfAborted()
    const result = await runIsolated({ path: filename, text }, requestId, signal, () => {})
    return { result, source: text, stdin: '' }
  }
  let data: RunSummary | undefined,
    output = '',
    truncated = false
  function append(source: string) {
    const n = Math.max(0, 120000 - output.length)
    if (source.length > n) truncated = true
    output += source.slice(0, n)
  }
  const { runPython } = await import('../python/runner')
  signal.throwIfAborted()
  data = await runPython({ source: text, filename, stdin, params: {}, datasets: [] }, signal, (event) => {
    if (signal.aborted) return
    if (event.stage) stage(event.stage)
    if (event.stdout) append(event.stdout)
    if (event.stderr) append(event.stderr)
  })
  signal.throwIfAborted()
  if (data.error) append((output && !output.endsWith('\n') ? '\n' : '') + data.error.message)
  return {
    result: {
      requestId,
      durationMs: Math.round(performance.now() - started),
      status: data.error ? 'failed' : 'finished',
      exitCode: data.error ? 1 : 0,
      output,
      truncated,
    },
    data,
    source: text,
    stdin,
  }
}
