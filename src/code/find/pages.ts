import type { FindOptions, ProjectFile } from '../contracts'
import { utf8 } from '../files'

// Scope these positions to this lease and search. The short checksum is
// only a staleness check, never an authorization or an arbitrary read key.
async function fingerprint(value: string) {
  const raw = await crypto.subtle.digest('SHA-256', utf8.encode(value))
  return Array.from(new Uint8Array(raw, 0, 8), (n) => n.toString(16).padStart(2, '0')).join('')
}
const stale = () => Error('搜索范围、文件清单或内容已变化，请移除 cursor 并从头查询。')
export function continuationFor(files: ProjectFile[], options: FindOptions, treeTruncated: boolean) {
  let stamp: Promise<string> | undefined
  function inventory() {
    return (stamp ??= fingerprint(
      JSON.stringify([
        'lease' in options ? options.lease : null,
        options.path,
        options.query,
        options.include,
        options.matchCase === true,
        options.whole === true,
        treeTruncated,
        files.map((f) => [f.path, f.size, f.modified]),
      ]),
    ))
  }
  async function marker(index: number, at: number, version?: string) {
    const pos = index.toString(36) + '.' + at.toString(36)
    return (
      pos +
      '.' +
      (await fingerprint((await inventory()) + ':' + pos + ':' + (version ?? ''))) +
      (version ? '.' + version : '')
    )
  }
  return {
    async start() {
      if (options.cursor === undefined) return { index: 0, at: 0, version: undefined }
      const raw = options.cursor
      if (
        typeof raw !== 'string' ||
        !/^[0-9a-z]{1,3}\.[0-9a-z]{1,5}\.[0-9a-f]{16}(?:\.[0-9a-f]{16})?$/.test(raw)
      )
        throw stale()
      const [file, pos, , version] = raw.split('.')
      const index = parseInt(file, 36),
        at = parseInt(pos, 36)
      if (
        index >= files.length ||
        at > files[index].size ||
        (at && !version) ||
        (await marker(index, at, version)) !== raw
      )
        throw stale()
      return { index, at, version }
    },
    async check(current: string | undefined, saved: string) {
      if (current === undefined || (await fingerprint(current)) !== saved) throw stale()
    },
    async after(index: number, at: number, version?: string) {
      return marker(index, at, version === undefined ? undefined : await fingerprint(version))
    },
  }
}

export function responseBudget(value?: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(2, Math.min(3800, Math.floor(value)))
    : 3800
}
export function completeJSON(value: unknown, budget: number) {
  const body = JSON.stringify(value)
  if (body.length <= budget) return body
  const fallback = JSON.stringify({ truncated: true, notice: '返回预算不足，请单独调用并收窄范围。' })
  if (fallback.length <= budget) return fallback
  return budget >= 18 ? '{"truncated":true}' : '{}'
}
