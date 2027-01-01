import { relativeName } from '../files'

export const manifestPath = 'package.json'
export const taskLabels = { test: '测试', types: '类型检查', build: '构建', lint: 'Lint' }
export type Kind = keyof typeof taskLabels
export type Stage = { name: string; phase: 'pre' | 'main' | 'post'; body: string }
export type Task = { name: string; kind: Kind; stages: Stage[]; entries: string[] }
export type Catalog = { version: string; tasks: Task[]; omitted: number }
export type TaskStamp = {
  name: string
  version: string
  kind: Kind
  entries: string[]
  fingerprint?: string
}

const skip =
  /(?:^|[-.:_/])(?:dev|serve|server|watch|interactive|start|preview|daemon|install|uninstall|release|publish|deploy|push|upload|download|remote|password|passwd|secret|auth|token|api[-_]?key|sk|nap|e2e|fix|update)(?:$|[-.:_/])/i
const kindOf = (name: string): Kind | undefined => {
  if (!/^[a-z][\w:.-]{0,62}$/i.test(name) || skip.test(name)) return
  if (/^(?:test|tests|spec|unit)(?:$|[:_.-])/i.test(name)) return 'test'
  if (/^(?:type-?check|type_check|check[:_.-]types?|types?|tsc)(?:$|[:_.-])/i.test(name)) return 'types'
  if (/^build(?:$|[:_.-])/i.test(name)) return 'build'
  if (/^(?:lint|eslint|check:lint)(?:$|[:_.-])/i.test(name)) return 'lint'
}

export function scriptTable(text: string): Record<string, unknown> {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('无法解析已保存的 package.json，请先核对 JSON。')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('package.json 格式无效。')
  if (!Object.hasOwn(value, 'scripts')) return {}
  if (!value.scripts || typeof value.scripts !== 'object' || Array.isArray(value.scripts))
    throw Error('请把 package.json 的 scripts 改成脚本名称和命令的对应表。')
  return value.scripts
}

export function stagesFor(table: Record<string, unknown>, name: string): Stage[] {
  const stages: Stage[] = []
  for (const phase of ['pre', 'main', 'post'] as const) {
    const key = phase === 'main' ? name : phase + name
    if (!Object.hasOwn(table, key)) continue
    const body = table[key]
    if (typeof body !== 'string') throw Error('任务或关联的前后脚本格式有误。')
    stages.push({ name: key, body, phase })
  }
  return stages
}

// Discovery only classifies declarations and never executes them.
// Every admitted script, its transitive imports and local tools still need review.
// Never construct commands from these tokens. npm receives only the exact table key.
function localPath(value: string) {
  if (!value || value.startsWith('-') || value.includes(':') || skip.test(value)) return
  try {
    return relativeName(value.replace(/^\.\//, ''))
  } catch {
    return
  }
}
function recognized(body: unknown): Kind | undefined {
  if (typeof body !== 'string' || body.length > 512) return
  const first = body.trim().split(/ +/, 1)[0]
  if (first === 'tsc' || first === 'vue-tsc') return 'types'
  if (first === 'eslint') return 'lint'
  if (first === 'jest' || first === 'vitest' || /^node +--test\b/.test(body.trim())) return 'test'
  if (first === 'vite') return 'build'
}
function inspect(body: string, kind: Kind): string[] | undefined {
  if (!body.trim() || body.length > 512) return
  const quoted = /^node +(?:(?:--test|--check) +)?"([\p{L}\p{N}_./ -]+\.[cm]?js)"$/u.exec(body.trim())
  if (quoted) {
    const path = localPath(quoted[1])
    return path ? [path] : undefined
  }
  if (!/^[\p{L}\p{N}_./ =-]+$/u.test(body)) return
  const [program, ...args] = body.trim().split(/ +/)
  if (args.length > 16) return
  if (program === 'node') {
    const test = args[0] === '--test'
    if (test || args[0] === '--check') args.shift()
    if ((!test && args.length !== 1) || args.length > 8) return
    const files: string[] = []
    for (const arg of args) {
      const path = localPath(arg)
      if (!path || !/\.[cm]?js$/i.test(path)) return
      files.push(path)
    }
    return files
  }
  if ((program === 'tsc' || program === 'vue-tsc') && (kind === 'types' || kind === 'build')) {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]
      if (
        [
          '--noEmit',
          '--pretty',
          '--skipLibCheck',
          '--incremental',
          '--noEmitOnError',
          '--strict',
          '-b',
          '--build',
        ].includes(arg)
      )
        continue
      if (arg === 'false' && args[i - 1] === '--pretty') continue
      if (arg === '-p' || arg === '--project') {
        const path = args[++i]
        if (path === '.' || localPath(path)) continue
      }
      return
    }
    return []
  }
  if (program === 'vite' && kind === 'build' && args.length === 1 && args[0] === 'build') return []
  if (program === 'vitest') {
    if (kind !== 'test' || args[0] !== 'run') return
    args.shift()
  }
  const flags =
    kind === 'test' && (program === 'vitest' || program === 'jest')
      ? ['--ci', '--runInBand', '--coverage', '--silent', '--passWithNoTests', '--run']
      : kind === 'lint' && program === 'eslint'
        ? ['--quiet', '--max-warnings=0', '--no-cache']
        : undefined
  if (!flags) return
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (flags.includes(arg) || arg === '.' || localPath(arg)) continue
    if (program === 'eslint' && arg === '--max-warnings' && /^\d{1,3}$/.test(args[++i])) continue
    return
  }
  return []
}

export function classify(table: Record<string, unknown>, name: string): Task | undefined {
  const kind = /^(?:check|verify)$/i.test(name) ? recognized(table[name]) : kindOf(name)
  if (!kind || !Object.hasOwn(table, name)) return
  let stages
  try {
    stages = stagesFor(table, name)
  } catch {
    return
  }
  const entries = new Set<string>()
  for (const stage of stages) {
    const files = inspect(stage.body, stage.phase === 'main' ? kind : (recognized(stage.body) ?? kind))
    if (!files) return
    for (const file of files) entries.add(file)
  }
  if (entries.size > 8) return
  return { name, kind, stages, entries: [...entries] }
}

export function catalog(text: string, version: string): Catalog {
  const table = scriptTable(text)
  const names = Object.keys(table)
  if (names.length > 4096) throw Error('此项目的脚本清单过大，请在编程台手动查看 package.json。')
  const tasks: Task[] = []
  const groups = Object.keys(taskLabels)
  for (const name of names) {
    const task = classify(table, name)
    if (task) tasks.push(task)
  }
  tasks.sort(
    (a, b) =>
      groups.indexOf(a.kind) - groups.indexOf(b.kind) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name),
  )
  return { tasks, version, omitted: names.length - tasks.reduce((sum, t) => sum + t.stages.length, 0) }
}
