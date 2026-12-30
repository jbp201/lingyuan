import type { RemoteOverview, RemoteEntry } from '../../../src/code/contracts'
import { address, endpointURL } from '../../../src/code/repository/remotes'
import { ordinaryRef, repository, type Repository } from '../git-policy'
import type { Root } from '../disk'
import { validOid } from '../git'
import { branchName } from './write'

export const changedRemote = () => Error('远程配置、分支或本机跟踪记录已变化，请刷新并重新核对。')
const unsupported = () => Error('此远程使用特殊地址、策略或分支映射。请用原有 Git 工具操作。')
const configNames =
  '^remote\\.[a-zA-Z0-9_.-]+\\.(url|pushurl|mirror|push|proxy|uploadpack|receivepack|promisor|vcs|fetch)$'
const selectable = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,59}$/
function remoteName(value: unknown): string {
  if (typeof value !== 'string' || !selectable.test(value) || value.toLowerCase() === 'head')
    throw unsupported()
  return branchName(value)
}
const options = { optional: true, effective: true }
async function configured(repo: Repository, args: string[], effective = true) {
  const data = await repo.run(
    ['config', ...(effective ? ['--includes'] : ['--local', '--no-includes']), '--null', ...args],
    { ...options, effective, limit: 120_000 },
  )
  return data.toString('utf8').split('\0').slice(0, -1)
}
async function exists(repo: Repository, args: string[]) {
  return !!(await repo.run(['config', '--includes', ...args], { ...options, presenceOnly: true })).length
}
async function names(repo: Repository) {
  const keys = await configured(repo, ['--name-only', '--get-regexp', configNames])
  const map = new Map<string, string[]>()
  for (const key of keys) {
    const name = key.slice(7, key.lastIndexOf('.'))
    if (!map.has(name)) map.set(name, [])
    map.get(name)!.push(key.slice(key.lastIndexOf('.') + 1))
  }
  return map
}

function one(values: string[]) {
  if (values.length !== 1) throw unsupported()
  return values[0]
}
export async function upstream(repo: Repository) {
  const prefix = 'branch.' + branchName(repo.branch) + '.'
  const [remotes, refs] = await Promise.all([
    configured(repo, ['--get-all', prefix + 'remote', '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,59}$']),
    configured(repo, ['--get-all', prefix + 'merge', '^refs/heads/']),
  ])
  if (!remotes.length && !refs.length) {
    if (
      (await exists(repo, ['--get-all', prefix + 'remote'])) ||
      (await exists(repo, ['--get-all', prefix + 'merge']))
    )
      throw unsupported()
    return
  }
  const ref = one(refs)
  if (!ref.startsWith('refs/heads/')) throw unsupported()
  return { remote: remoteName(one(remotes)), branch: branchName(ref.slice(11)) }
}

export function trackingRef(remote: string, branch: string) {
  if (/^HEAD(?:\/|$)/i.test(branch)) throw unsupported()
  return 'refs/remotes/' + remoteName(remote) + '/' + branchName(branch)
}
export async function tracking(repo: Repository, remote: string, branch: string) {
  const ref = trackingRef(remote, branch)
  await ordinaryRef(repo.root, ref)
  const same = (await repo.line(['for-each-ref', '--format=%(refname)', 'refs/remotes/']))
    .split('\n')
    .filter((name) => name.normalize('NFC').toLowerCase() === ref.normalize('NFC').toLowerCase())
  if (same.length > 1 || (same.length === 1 && same[0] !== ref)) throw unsupported()
  if (await repo.line(['symbolic-ref', '--quiet', '--no-recurse', ref], { optional: true }))
    throw unsupported()
  const oid = await repo.line(['rev-parse', '--quiet', '--verify', ref + '^{commit}'], { optional: true })
  if (oid && !validOid(oid)) throw changedRemote()
  return oid || null
}

// Read no unfiltered endpoint value. Existing Git profiles may contain legacy
// credential URLs or multiple push destinations. Neither is a review candidate.
async function selected(
  repo: Repository,
  name: string,
  branch: string,
  map: Map<string, string[]>,
  tracked: boolean,
): Promise<RemoteEntry> {
  const keys = map.get(remoteName(name)) ?? []
  if ([...map.keys()].filter((v) => v.toLowerCase() === name.toLowerCase()).length !== 1)
    throw unsupported()
  if (keys.length !== 2 || !keys.includes('url') || !keys.includes('fetch')) throw unsupported()
  const key = 'remote.' + name
  const args = ['--get-all', key + '.url', '^https://[a-zA-Z0-9.-]+/[^#%?:@[:space:]]+$']
  const url = one(await configured(repo, args, false))
  if (url !== one(await configured(repo, args))) throw unsupported()
  const point = address(url)
  if (endpointURL(point) !== url.replace(/\/$/, '').replace(/^https:\/\/[^/]+/, 'https://' + point.host))
    throw unsupported()
  const mapRef = one(await configured(repo, ['--get-all', key + '.fetch', '^[+]?refs/heads/'])).replace(
    /^\+/,
    '',
  )
  const ref = trackingRef(name, branch)
  if (
    mapRef !== 'refs/heads/*:refs/remotes/' + name + '/*' &&
    mapRef !== 'refs/heads/' + branch + ':' + ref
  )
    throw unsupported()
  return { ...point, name, branch, head: await tracking(repo, name, branch), tracked }
}

export async function checkOrigin(repo: Repository) {
  const map = await names(repo)
  if (
    [...map.keys()].some((n) => n.toLowerCase() === 'origin') ||
    (await exists(repo, ['--get-regexp', '^remote\\.origin\\.']))
  )
    throw Error('已有 origin 或同名远程设置。请先核对原有配置。')
}
export async function currentRemote(repo: Repository, remote: string, branch: string) {
  const upstreamInfo = await upstream(repo)
  if (upstreamInfo && (upstreamInfo.remote !== remote || upstreamInfo.branch !== branch))
    throw Error('此分支已有上游，请先核对当前跟踪关系。')
  return selected(repo, remote, branch, await names(repo), !!upstreamInfo)
}

export async function externalPolicy(
  repo: Repository,
  kind: 'origin' | 'fetch' | 'push' | 'advance',
  target?: string,
) {
  if (await exists(repo, ['--get-regexp', '^url\\..+\\.(insteadof|pushinsteadof)$']))
    throw Error('检测到 Git 地址改写。为避免连接到其他项目，请用原有 Git 工具处理。')
  if (kind === 'push' || kind === 'fetch') {
    if (
      (
        await repo.run(
          [
            'config',
            '--local',
            '--includes',
            '--get-regexp',
            '^credential(\\..+)?\\.(helper|provider|username|usehttppath)$',
          ],
          { optional: true, presenceOnly: true },
        )
      ).length
    )
      throw Error('此仓库单独指定了身份设置，请用原有 Git 工具连接。')
    if (
      await exists(repo, [
        '--get-regexp',
        '^http(\\..+)?\\.(proxy|extraheader|cookiefile|sslcert|sslkey|pinnedpubkey)$',
      ])
    )
      throw Error('此 Git 环境需要额外的网络或身份设置，请在已配置的 Git 工具中继续。')
  }
  const prefix = 'branch.' + repo.branch + '.'
  if (kind === 'push') {
    const different = '!^' + remoteName(target).replaceAll('.', '\\.') + '$'
    if (
      (await exists(repo, [
        '--get-regexp',
        '^push\\.(gpgsign|recursesubmodules)$',
        '!^(no|off|false|0)$',
      ])) ||
      (await exists(repo, ['--get-all', 'push.pushOption'])) ||
      (await exists(repo, ['--get-all', 'remote.pushDefault', different])) ||
      (await exists(repo, ['--get-all', prefix + 'pushRemote', different]))
    )
      throw Error('检测到专用推送策略，请在原 Git 工具中执行。')
  }
  if (kind === 'advance') {
    if (
      (await exists(repo, [
        '--get-regexp',
        '^merge\\.(verifysignatures|autostash)$',
        '!^(no|off|false|0)$',
      ])) ||
      (await exists(repo, ['--get-all', prefix + 'mergeoptions']))
    )
      throw Error('此分支有额外合并策略，请在原有 Git 工具中继续。')
  }
}

export async function remoteOverview(root: Root): Promise<RemoteOverview> {
  const repo = await repository(root, 'remote')
  const map = await names(repo)
  const entries: RemoteEntry[] = []
  const canAdd = ![...map.keys()].some((n) => n.toLowerCase() === 'origin')
  const output = { branch: repo.branch, head: repo.head, entries, skipped: 0, canAdd }
  let match
  try {
    match = await upstream(repo)
  } catch {
    return { ...output, blocked: '当前分支使用特殊上游。请在原 Git 工具中核对。' }
  }
  const list = match
    ? [match.remote]
    : [...map.keys()].sort((a, b) => Number(b === 'origin') - Number(a === 'origin'))
  for (const name of list.slice(0, 12)) {
    try {
      entries.push(await selected(repo, name, match?.branch ?? repo.branch, map, !!match))
    } catch {
      /* Unknown or credential-bearing targets remain private. */
    }
  }
  return { ...output, skipped: list.length - entries.length }
}
