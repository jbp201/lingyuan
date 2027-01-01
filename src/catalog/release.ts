import { unpackSignature } from './signed'
import { isAndroid, platform, readPublic } from '../platform'
import manifest from '../../package.json'
export const clientVersion = import.meta.env.VITE_LINGYUAN_VERSION || manifest.version
export const site = 'https://tonkenbyg.com/lingyuan/'
export const repo = 'https://github.com/jbp201/lingyuan'
export type ReleaseFile = {
  name: string
  bytes: number
  sha256: string
  type: 'apk' | 'exe' | 'zip' | 'guide'
  local: boolean
}
export interface Release {
  signed?: string
  app: 'lingyuan'
  version: string
  versionCode: number
  date: string
  notes: string[]
  files: ReleaseFile[]
}
export const fileURL = (release: Release, file: ReleaseFile, github = false) =>
  github || !file.local
    ? repo + '/releases/download/v' + release.version + '/' + file.name
    : site + 'downloads/' + file.name
const validVersion = /^\d+\.\d+\.\d+(?:-(?:preview|rc|beta)\.\d+)?$/
export function versionGreater(incoming: string, current = clientVersion) {
  const keys = (value: string) => {
    const [stable, pre] = value.split('-')
    const [kind, index] = pre?.split('.') || []
    return [
      ...stable.split('.').map(Number),
      kind ? ['preview', 'beta', 'rc'].indexOf(kind) : 3,
      Number(index) || 0,
    ]
  }
  const a = keys(incoming),
    b = keys(current)
  const i = a.findIndex((value, i) => value !== b[i])
  return i >= 0 && a[i] > b[i]
}
export type Installed = { version: string; code?: number }
export const bundledBuild: Installed = {
  version: clientVersion,
  code: isAndroid ? manifest.androidVersionCode : undefined,
}
export async function installedBuild(): Promise<Installed> {
  const actual = isAndroid && (await platform.installedBuild?.().catch(() => undefined))
  return actual && Number.isSafeInteger(actual.code) && actual.code > 0 && validVersion.test(actual.version)
    ? actual
    : bundledBuild
}

/** Android accepts upgrades by the installed variant's code. A repack
 * with the same human-readable version still needs to appear here. */
export function compareRelease(incoming: Pick<Release, 'version' | 'versionCode'>, local: Installed) {
  if (local.code !== undefined) {
    if (incoming.versionCode > local.code) return 'update'
    if (incoming.versionCode < local.code) return 'ahead'
    return 'current'
  }
  return versionGreater(incoming.version, local.version)
    ? 'update'
    : incoming.version === local.version
      ? 'current'
      : 'ahead'
}

export async function latestRelease(signal: AbortSignal): Promise<Release> {
  const raw = await readPublic(site + 'release.json', signal)
  return verifyRelease(raw)
}
export async function verifyRelease(raw: string): Promise<Release> {
  const release: Release = await unpackSignature(raw)
  if (
    release.app !== 'lingyuan' ||
    !validVersion.test(release.version) ||
    !Number.isSafeInteger(release.versionCode) ||
    release.versionCode < 1 ||
    !Array.isArray(release.files) ||
    !release.files.length ||
    release.files.length > 16 ||
    !Array.isArray(release.notes) ||
    !release.notes.every((n) => typeof n === 'string') ||
    !release.files.every(
      (f) =>
        f &&
        /^[A-Za-z0-9][A-Za-z0-9._-]+\.(apk|exe|zip|html)$/.test(f.name) &&
        ['exe', 'zip', 'apk', 'guide'].includes(f.type) &&
        Number.isSafeInteger(f.bytes) &&
        f.bytes > 0 &&
        /^[a-f0-9]{64}$/.test(f.sha256),
    )
  )
    throw new Error('无法读取新版本说明。')
  return { ...release, signed: raw }
}
