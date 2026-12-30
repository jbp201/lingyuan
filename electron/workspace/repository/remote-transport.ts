import { spawn } from 'node:child_process'
import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { childEnvironment, executable, terminate } from '../commands'
import { inside, verifyRoot, type Root } from '../disk'
import { metadata, type Repository } from '../git-policy'
import { validOid } from '../git'
import { endpointURL, type Endpoint } from '../../../src/code/repository/remotes'

const windows = process.platform === 'win32'
type Helper = 'manager' | 'manager-core' | 'wincred'
export type TransportProfile = { binary: string; helper?: Helper; folders: string[]; usePath: boolean }
export type Guard = { signal: AbortSignal; valid: () => void }
export const authLabel = (profile: TransportProfile) =>
  profile.helper ? ('manager' as const) : ('public' as const)
export const transferFailed = () =>
  Error('HTTPS 操作未完成。请核对仓库、分支、网络及本机 Git 登录状态。请勿在地址中填写密码或令牌。')

async function scratch<T>(root: Root, run: (dir: string) => Promise<T>) {
  const parent = await realpath(tmpdir())
  if (inside(root, parent)) throw Error('系统临时目录位于当前项目内，请使用原有 Git 工具。')
  const dir = await mkdtemp(join(parent, 'ly-git-'))
  const initial = await lstat(dir, { bigint: true })
  try {
    if (
      !initial.isDirectory() ||
      initial.isSymbolicLink() ||
      dirname(dir) !== parent ||
      dir !== (await realpath(dir))
    )
      throw transferFailed()
    return await run(dir)
  } finally {
    // Only our fresh private scratch directory, never a repository selected by the user.
    const now = await lstat(dir, { bigint: true }).catch(() => null)
    if (
      now?.isDirectory() &&
      !now.isSymbolicLink() &&
      now.dev === initial.dev &&
      now.ino === initial.ino &&
      dirname(dir) === parent &&
      dir === (await realpath(dir).catch(() => null))
    )
      await rm(dir, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
  }
}

function command(
  binary: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  args: string[],
  guard: Guard | undefined,
  capture: boolean,
  optional = false,
) {
  guard?.valid()
  guard?.signal.throwIfAborted()
  return new Promise<string | undefined>((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd,
      env,
      windowsHide: true,
      shell: false,
      detached: !windows,
      stdio: ['ignore', capture ? 'pipe' : 'ignore', 'ignore'],
    })
    let text = '',
      failed = false
    const stop = () => {
      if (failed) return
      failed = true
      terminate(child)
    }
    const timer = setTimeout(stop, guard ? 180_000 : 12_000)
    const monitor =
      guard &&
      setInterval(() => {
        try {
          guard.valid()
        } catch {
          stop()
        }
      }, 1000)
    guard?.signal.addEventListener('abort', stop, { once: true })
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (text.length + chunk.length > 4000) stop()
      else if (!failed) text += chunk
    })
    child.once('error', stop)
    child.once('close', (code) => {
      clearTimeout(timer)
      if (monitor) clearInterval(monitor)
      guard?.signal.removeEventListener('abort', stop)
      if (guard?.signal.aborted) reject(Error('已请求停止。请先核对本地与远程状态，再决定是否重试。'))
      else if (failed) reject(Error('Git 操作超时或未能确认结果，请先核对实际状态。'))
      else if (code === 0) resolve(text.trim())
      else if (optional && code === 1) resolve(undefined)
      else reject(transferFailed())
    })
  })
}

// Probe only exact, fixed helper names in the Git installation. Configured
// scripts, command-line options and arbitrary paths are never fetched or run.
// No credential fill/store/erase protocol is implemented or observed here.
export async function profile(root: Root, point: Endpoint): Promise<TransportProfile> {
  const binary = await executable('git', root)
  const anonymous = { binary, folders: [], usePath: false }
  if (!windows) return anonymous
  const base = dirname(dirname(binary))
  const folders = [dirname(binary), join(base, 'cmd'), join(base, 'usr', 'bin')]
  for (const name of ['mingw64', 'mingw32', 'clangarm64', 'ucrt64']) {
    folders.push(join(base, name, 'bin'), join(base, name, 'libexec', 'git-core'))
  }
  if (inside(root, base)) return anonymous
  return scratch(root, async (dir) => {
    const env = childEnvironment(root)
    env.GIT_CEILING_DIRECTORIES = dirname(dir)
    env.GIT_ALLOW_PROTOCOL = ''
    for (const key of ['GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_GLOBAL', 'XDG_CONFIG_HOME'])
      if (process.env[key] !== undefined) env[key] = process.env[key]
    const config = (args: string[], capture = false) =>
      command(binary, dir, env, ['--no-pager', 'config', '--includes', ...args], undefined, capture, true)
    if (
      (await config([
        '--get-regexp',
        '^http(\\..+)?\\.(proxy|extraheader|cookiefile|sslcert|sslkey|pinnedpubkey)$',
      ])) !== undefined
    )
      throw Error('本机 Git 使用额外的网络或身份设置。请在已配置的 Git 工具中连接。')
    let helper: Helper | undefined
    for (const fixed of ['manager', 'manager-core', 'wincred'] as const) {
      if ((await config(['--get-all', 'credential.helper', '^' + fixed + '$'])) !== undefined) {
        helper = fixed
        break
      }
    }
    if (
      !helper ||
      (await config(['--get-all', 'credential.helper', '!^' + helper + '$'])) !== undefined ||
      (await config(['--get-regexp', '^credential\\..+\\.helper$'])) !== undefined
    )
      return anonymous
    let ready = false
    for (const folder of folders) {
      const file = join(folder, 'git-credential-' + helper + '.exe')
      const full = await realpath(file).catch(() => null)
      if (
        full &&
        full.toLowerCase() === file.toLowerCase() &&
        !inside(root, full) &&
        (await lstat(full)).isFile()
      ) {
        ready = true
        break
      }
    }
    if (!ready) return anonymous
    const match = await config(
      ['--bool', '--get-urlmatch', 'credential.useHttpPath', endpointURL(point)],
      true,
    )
    return { binary, helper, folders, usePath: match === 'true' }
  })
}

const flags = [
  '--no-pager',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.symlinks=false',
  '-c',
  'core.protectNTFS=true',
  '-c',
  'maintenance.auto=false',
  '-c',
  'gc.auto=0',
  '-c',
  'http.followRedirects=false',
  '-c',
  'http.sslVerify=true',
  '-c',
  'http.lowSpeedLimit=100',
  '-c',
  'http.lowSpeedTime=45',
  '-c',
  'credential.interactive=false',
  '-c',
  'credential.helper=',
  '-c',
  'fetch.fsckObjects=true',
  '-c',
  'transfer.fsckObjects=true',
  '-c',
  'fetch.recurseSubmodules=false',
]

// Run HTTPS Git in our own empty directory with no project, user, system,
// command or inherited proxy configuration. The original project contributes
// its object store alone. It grants no refspecs, aliases or upload commands.
async function isolated<T>(
  root: Root,
  profile: TransportProfile,
  guard: Guard,
  use: (
    run: (args: string[], capture?: boolean) => Promise<string>,
    env: NodeJS.ProcessEnv,
    dir: string,
  ) => Promise<T>,
) {
  return scratch(root, async (dir) => {
    const args = [...flags]
    const env = childEnvironment(root)
    for (const key of Object.keys(env))
      if (/^(home|userprofile|path|tmp|temp|tmpdir)$/i.test(key)) delete env[key]
    const system = process.env.SystemRoot
    const path =
      windows && system
        ? [...profile.folders, dirname(profile.binary), join(system, 'System32'), system].join(delimiter)
        : '/usr/bin:/bin'
    Object.assign(env, {
      HOME: dir,
      USERPROFILE: dir,
      TMP: dir,
      TEMP: dir,
      TMPDIR: dir,
      PATH: path,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: 'https',
      GIT_CEILING_DIRECTORIES: dirname(dir),
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GCM_GUI_PROMPT: '0',
      GCM_CREDENTIAL_STORE: 'wincredman',
    })
    if (windows) args.push('-c', 'http.sslBackend=schannel')
    if (profile.helper)
      args.push(
        '-c',
        'credential.helper=' + profile.helper,
        '-c',
        'credential.useHttpPath=' + String(profile.usePath),
      )
    return use(
      async (cmd, capture = false) => {
        await verifyRoot(root)
        const output = await command(profile.binary, dir, env, [...args, ...cmd], guard, capture)
        await verifyRoot(root)
        return output ?? ''
      },
      env,
      dir,
    )
  })
}
type NetworkRequest = { profile: TransportProfile; guard: Guard; endpoint: Endpoint }
type BranchRequest = NetworkRequest & {
  repo: Repository
  branch: string
  previous: string | null
  recheck: () => Promise<void>
}
const temporaryRef = 'refs/remotes/lingyuan/received'

export async function exchange(request: BranchRequest, kind: 'fetch' | 'push') {
  const { repo, profile, endpoint, branch, previous, guard } = request
  const format = await repo.line(['rev-parse', '--show-object-format'])
  if (!['sha1', 'sha256'].includes(format)) throw transferFailed()
  return isolated(repo.root, profile, guard, async (run, env, dir) => {
    await run(['init', '--bare', '--quiet', '--template=', '--object-format=' + format, '.'])
    env.GIT_DIR = dir
    env.GIT_OBJECT_DIRECTORY = join(metadata(repo.root), 'objects')
    const url = endpointURL(endpoint)
    const target = 'refs/heads/' + branch
    if (kind === 'fetch') {
      await run([
        'fetch',
        '--quiet',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-auto-maintenance',
        '--no-write-fetch-head',
        '--refmap=',
        '--',
        url,
        target + ':' + temporaryRef,
      ])
      const head = await run(['rev-parse', '--verify', temporaryRef + '^{commit}'], true)
      if (!validOid(head)) throw transferFailed()
      return head
    }
    if (!repo.head || !validOid(repo.head)) throw transferFailed()
    const row = await run(['ls-remote', '--refs', '--', url, target], true)
    if (row !== (previous ? previous + '\t' + target : ''))
      throw Error('远程分支与本机记录不同。请先获取更新，核对同步方向。')
    await request.recheck()
    // Exact source object and one destination. Never force, mirror, delete,
    // follow tags, recurse through submodules or pass the repository's config.
    try {
      await run([
        'push',
        '--quiet',
        '--no-follow-tags',
        '--no-recurse-submodules',
        '--',
        url,
        repo.head + ':' + target,
      ])
    } catch {
      throw Error('未能确认推送结果。请先获取更新核对远程分支，再检查权限与登录状态。')
    }
    return repo.head
  })
}

export function download(root: Root, { profile, endpoint, guard }: NetworkRequest) {
  return isolated(root, profile, guard, async (run) => {
    await run([
      'clone',
      '--quiet',
      '--no-local',
      '--no-recurse-submodules',
      '--no-checkout',
      '--template=',
      '--origin=origin',
      '--',
      endpointURL(endpoint),
      root.base,
    ])
  })
}
