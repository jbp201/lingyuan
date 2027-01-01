import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { access, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import type {
  CommandPlan,
  CommandResult,
  WorkspaceCommand,
  WorkspaceOutput,
} from '../../src/code/contracts'
import { relativeName } from '../../src/code/files'
import { inside, readDisk, verifyRoot, type Root } from './disk'
import { verifyGitRoot } from './worktrees/layout'
import { reviewPackage } from './project-tasks'

const windows = process.platform === 'win32'
const maxOutput = 128_000
const timeoutMs = 120_000
type Prepared = {
  plan: CommandPlan
  binary: string
  args: string[]
  observed?: { path: string; version: string }[]
}

async function binaryAt(root: Root, location: string) {
  try {
    const full = await realpath(location)
    if (inside(root, full) || !(await stat(full)).isFile()) return
    await access(full, constants.X_OK)
    return full
  } catch {
    return
  }
}

async function onPath(name: string, root: Root) {
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(folder)) continue
    const file = await binaryAt(root, join(folder, windows ? name + '.exe' : name))
    if (file) return file
  }
}

// Prefer the user's Git. The optional Windows distribution stays under the
// installed application and is never added to PATH or used for other commands.
export async function gitExecutable(root: Root) {
  const installed = await onPath('git', root)
  if (installed) return { binary: installed, runtime: 'system' as const }
  if (!windows) return
  for (const base of [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'),
  ]) {
    if (!base || !isAbsolute(base)) continue
    const binary = await binaryAt(root, join(base, 'Git', 'cmd', 'git.exe'))
    if (binary) return { binary, runtime: 'system' as const }
  }
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (!resources || !isAbsolute(resources)) return
  const binary = await binaryAt(root, join(resources, 'git', 'cmd', 'git.exe'))
  if (
    binary &&
    binary.toLowerCase() === join(await realpath(resources), 'git', 'cmd', 'git.exe').toLowerCase()
  )
    return { binary, runtime: 'bundled' as const }
}

export async function executable(name: string, root: Root): Promise<string> {
  if (name === 'git') {
    const git = await gitExecutable(root)
    if (!git) throw new Error('未找到 Git。请安装包含 Git 组件的灵元，或安装 Git for Windows 后重新启动。')
    return git.binary
  }
  const binary = await onPath(name, root)
  if (binary) return binary
  throw new Error('本机未找到 ' + name + '，可使用工作台内置的 JS 沙盒和语法检查。')
}

export function childEnvironment(root: Root): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  const keep =
    /^(?:home|userprofile|path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|lang|lc_all|appdata|localappdata|programfiles|programfiles\(x86\)|number_of_processors)$/i
  for (const [name, value] of Object.entries(process.env)) if (keep.test(name) && value) env[name] = value
  return {
    ...env,
    NO_COLOR: '1',
    CI: 'true',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_CEILING_DIRECTORIES: dirname(root.base),
    GIT_PAGER: 'cat',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
  }
}

function quoted(args: string[]) {
  return args.map((arg) => (/^[a-z0-9_./:@-]+$/i.test(arg) ? arg : JSON.stringify(arg))).join(' ')
}

export async function planCommand(root: Root, input: WorkspaceCommand, runId?: string): Promise<Prepared> {
  const { program, args } = input
  if (
    input.expectedPackage !== undefined &&
    (program !== 'npm' ||
      typeof input.expectedPackage !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(input.expectedPackage))
  )
    throw Error('无效的项目清单版本。')
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || /[\p{Cc}]/u.test(arg)))
    throw new Error('命令参数格式无效。')
  const plan: CommandPlan = {
    id: randomUUID(),
    lease: root.project.lease,
    command: structuredClone(input),
    runId,
    preview: '',
  }
  let prepared: Prepared
  let detail = ''
  if (program === 'git') {
    await verifyGitRoot(root)
    const binary = await executable('git', root)
    const [action, path] = args
    let command: string[]
    if (action === 'status' && args.length === 1) command = ['status', '--short', '--branch']
    else if (action === 'diff' && args.length === 1)
      command = ['diff', '--no-ext-diff', '--no-textconv', '--stat']
    else if (action === 'diff' && args.length === 2 && path)
      command = ['diff', '--no-ext-diff', '--no-textconv', '--', relativeName(path)]
    else if (action === 'log' && args.length === 1) command = ['log', '-10', '--oneline', '--no-decorate']
    else throw new Error('仅支持 git status、git diff [文件] 和 git log。')
    prepared = { plan, binary, args: command }
  } else if (program === 'node') {
    const check = args.length === 2 && args[0] === '--check'
    if (!check && args.length !== 1) throw new Error('请选择要运行或检查的单个 JavaScript 文件。')
    const path = relativeName(args.at(-1) ?? '')
    if (!/\.(?:js|mjs|cjs)$/i.test(path)) throw new Error('仅支持项目中的 JavaScript 文件。')
    const file = await readDisk(root, path)
    if (!file) throw new Error('脚本不存在。')
    prepared = {
      plan,
      binary: await executable('node', root),
      args: [...(check ? ['--check'] : []), '--', './' + path],
      observed: [{ path, version: file.document.version }],
    }
    if (!check) detail = file.document.text.slice(0, 2400)
  } else if (program === 'npm') {
    if (args.length !== 2 || args[0] !== 'run' || !/^[\w][\w:.-]{0,96}$/.test(args[1]))
      throw new Error('仅可运行 package.json 内已声明的脚本。')
    const review = await reviewPackage(root, args[1], input.expectedPackage, runId)
    detail = review.detail
    if (review.task) {
      plan.task = review.task
      plan.taskRoot = root.base
    }
    const binary = await executable(windows ? 'node' : 'npm', root)
    const command = [...args]
    if (windows) {
      const cli = join(dirname(binary), 'node_modules', 'npm', 'bin', 'npm-cli.js')
      try {
        const path = await realpath(cli)
        if (inside(root, path) || !(await stat(path)).isFile()) throw Error()
        await access(path, constants.R_OK)
      } catch {
        throw new Error('此 Node.js 安装中没有 npm 命令。')
      }
      command.unshift(cli)
    }
    prepared = {
      plan,
      binary,
      args: command,
      observed: review.observed,
    }
  } else throw new Error('此命令不在项目工具支持的范围内。')
  plan.preview = [
    program === 'npm' ? '工作目录 · ' + root.base : root.base,
    quoted([prepared.binary, ...prepared.args]),
    detail,
    '在本机以当前用户权限运行。脚本可能访问文件及网络，其操作无法通过编辑器撤销。',
  ]
    .filter(Boolean)
    .join('\n\n')
  return prepared
}

export function terminate(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return
  if (windows && process.env.SystemRoot) {
    const taskkill = spawn(
      join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'],
      { shell: false, windowsHide: true, stdio: 'ignore' },
    )
    taskkill.on('error', () => child.kill())
    taskkill.on('exit', (code) => {
      if (code !== 0) child.kill()
    })
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    child.kill()
  }
}

export async function executeCommand(
  root: Root,
  prepared: Prepared,
  requestId: string,
  signal: AbortSignal,
  emit: (event: WorkspaceOutput) => void,
): Promise<CommandResult> {
  await verifyRoot(root)
  const { observed, binary, plan } = prepared
  const read = plan.command.program === 'git' ? await (await import('./git')).gitReader(root) : undefined
  if (read && read.binary !== binary) throw Error('Git 组件已变化，请重新核对。')
  const args = read ? [...read.flags, ...prepared.args] : prepared.args
  for (const item of observed ?? [])
    if ((await readDisk(root, item.path))?.document.version !== item.version)
      throw new Error('命令对应的脚本已改变，请重新审阅。')
  signal.throwIfAborted()
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const process = spawn(binary, args, {
      cwd: root.base,
      env: plan.task
        ? { ...childEnvironment(root), npm_config_offline: 'true' }
        : (read?.env ?? childEnvironment(root)),
      shell: false,
      windowsHide: true,
      detached: !windows,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let truncated = false
    let timedOut = false
    const stop = () => terminate(process)
    signal.addEventListener('abort', stop, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMs)
    for (const channel of ['stdout', 'stderr'] as const) {
      process[channel].setEncoding('utf8')
      process[channel].on('data', (chunk: string) => {
        const value = chunk.replace(/\b(?:sk-|nap_)[\w-]{8,}/g, '[已隐藏]')
        const text = value.slice(0, maxOutput - output.length)
        if (text.length !== value.length) truncated = true
        if (!text) return
        output += text
        emit({ requestId, runId: plan.runId, lease: plan.lease, channel, text })
      })
    }
    function cleanup() {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
    }
    process.once('error', (error) => {
      cleanup()
      reject(error)
    })
    process.once('close', (exitCode) => {
      cleanup()
      resolve({
        requestId,
        exitCode,
        output,
        truncated,
        durationMs: Date.now() - started,
        status: signal.aborted
          ? 'cancelled'
          : timedOut
            ? 'timeout'
            : exitCode === 0
              ? 'finished'
              : 'failed',
      })
    })
  })
}
