import type { RepositoryPath } from './contracts'

export type Endpoint = { host: string; project: string }
export type RemoteEntry = Endpoint & { name: string; branch: string; head: string | null; tracked: boolean }
export type RemoteOverview = {
  branch: string
  head: string | null
  entries: RemoteEntry[]
  skipped: number
  canAdd: boolean
  blocked?: string
}

export type RemoteIntent =
  { kind: 'origin'; url: string } | { kind: 'fetch' | 'push' | 'advance'; remote: string; branch: string }
export type RemotePlan = Endpoint & {
  lease: string
  id: string
  kind: RemoteIntent['kind']
  branch: string
  head: string | null
  remote: string
  target: string
  targetHead: string | null
  track: boolean
  auth: 'manager' | 'public' | 'local'
  expires: number
  count: number
  commits: { short: string; subject: string }[]
  files: RepositoryPath[]
  carried: number
}

export type RemoteReceipt = {
  kind: RemotePlan['kind']
  message: string
  notice?: string
  files: RepositoryPath[]
}
export type ClonePlan = Endpoint & {
  id: string
  target: string
  auth: 'manager' | 'public'
  expires: number
}
export type CloneReceipt = {
  target: string
  branch: string
  head: string | null
  folderId?: string
  notice?: string
}

// The input field and native service apply the same narrow address contract.
// No userinfo, custom protocol, query, fragment, local host or HTTP fallback.
// Service code always reconstructs the address from the validated components.
export function address(url: unknown): Endpoint {
  const invalid = () => Error('请使用不含账号、密码、访问令牌或参数的公开域名 HTTPS 仓库地址。')
  if (typeof url !== 'string' || url.length > 520 || !url.startsWith('https://')) throw invalid()
  const [host, ...parts] = url.slice(8).replace(/\/$/, '').split('/')
  const labels = host.split('.')
  if (
    host.length > 253 ||
    labels.length < 2 ||
    labels.some((label) => !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label)) ||
    !/^[a-z]{2,63}$/i.test(labels.at(-1)!) ||
    /(?:^|\.)(?:localhost|local|lan|internal|home|intranet|arpa|onion)$/i.test(host) ||
    !parts.length ||
    parts.length > 16 ||
    parts.some(
      (p) =>
        !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,119}$/u.test(p) ||
        p.endsWith('.') ||
        p.includes('..') ||
        /^(?:gh[porsu]_|github_pat_|glpat-|gitea_|sk-)/i.test(p),
    )
  )
    throw invalid()
  return { host: host.toLowerCase(), project: parts.join('/') }
}
export const endpointURL = (point: Endpoint) => 'https://' + point.host + '/' + point.project

export function localRequest(intent: RemoteIntent): RemoteIntent {
  if (intent?.kind === 'origin') return { kind: 'origin', url: endpointURL(address(intent.url)) }
  if (
    !intent ||
    !['fetch', 'push', 'advance'].includes(intent.kind) ||
    typeof intent.remote !== 'string' ||
    typeof intent.branch !== 'string' ||
    intent.remote.length > 60 ||
    intent.branch.length > 240
  )
    throw Error('请在本机选择远程和目标分支。')
  return { kind: intent.kind, remote: intent.remote, branch: intent.branch }
}
