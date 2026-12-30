import type { FileSnapshot, SourceFile } from '../../contracts'
import { redact } from '../../../engine/common'
import { suspectedSecret } from '../../../folder-guides/model'
import { parentPath, utf8 } from '../../files'
import type { Session } from '../run'
import type { Snapshot } from '../report'
import { pathOf, pythonFile, type Request } from '../schema'
import type { Task, Reply } from './worker'

const maxFile = 512 * 1024
const timeout = () => new DOMException('Python 静态查询超时。', 'TimeoutError')
function allowed(path: string) {
  try {
    return pythonFile(path) && pathOf(path) === path && !suspectedSecret(path) && redact(path) === path
  } catch {
    return false
  }
}

function exchange(worker: Worker, task: Task, signal: AbortSignal, until: number) {
  signal.throwIfAborted()
  const time = until - performance.now()
  if (time <= 0) throw timeout()
  return new Promise<Reply>((resolve, reject) => {
    const close = () => {
      signal.removeEventListener('abort', abort)
      clearTimeout(timer)
      worker.onmessage = null
      worker.onmessageerror = null
      worker.onerror = null
    }
    const fail = (reason?: unknown) => {
      close()
      reject(reason ?? Error('Python lookup failed'))
    }
    const abort = () => fail(signal.reason)
    const timer = setTimeout(() => fail(timeout()), time)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      fail()
    }
    worker.onmessageerror = () => fail()
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      close()
      resolve(data)
    }
    try {
      worker.postMessage(task)
    } catch (error) {
      fail(error)
    }
  })
}

/** Reads are restricted to exact entries in the saved inventory. A
 * dependency found by the parser cannot introduce another path. */
export async function pythonLookup(query: Request, session: Session, known?: FileSnapshot[]) {
  const { workspace, lease, check, signal } = session
  const stored = query.path ? await workspace.searchSnapshot(lease) : known
  check()
  const state = workspace.getState()
  const memory = stored && new Map(stored.map((file) => [file.path, file]))
  const available = new Map(
    (stored ?? state.files).filter((item) => allowed(item.path)).map((item) => [item.path, item.size]),
  )
  const outline = query.action === 'symbols' && !query.symbol
  const project = query.action === 'references' || (query.action === 'symbols' && !outline)
  const mobile = matchMedia('(pointer: coarse)').matches
  const maxCount = project ? (mobile ? 100 : 250) : 48
  const maxBytes = (mobile ? 1536 : 3072) * 1024
  if (!available.size) throw Error('当前项目没有可供查询的已保存 Python 文件。')
  if (query.path && !available.has(query.path))
    throw Error('未能读取该项目中的 Python 文件，请核对相对路径和大小写。')
  if (query.path && (available.get(query.path) ?? 0) > maxFile)
    throw Error('当前文件过大，Python 静态查询每份最多 512 KiB。')
  const dir = parentPath(query.path ?? '')
  const rank = (path: string) => {
    if (path === query.path) return 0
    if ((available.get(path) ?? 0) > maxFile) return 3
    return parentPath(path) === dir ? 1 : 2
  }
  const paths = outline
    ? [query.path!]
    : [...available.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
  const input = {
    sources: [] as SourceFile[],
    versions: new Map<string, string>(),
    incomplete: !outline && state.truncated,
    total: paths.length,
  } satisfies Snapshot
  const pending = new Set(query.path ? [query.path] : [])
  const seen = new Set<string>()
  let sweep = project && query.action === 'symbols'
  let cursor = 0,
    bytes = 0
  let worker: Worker | undefined
  const until = performance.now() + 25_000
  try {
    while (true) {
      check()
      if (performance.now() >= until) throw timeout()
      const batch: string[] = []
      const width = Math.max(1, Math.min(4, maxCount - seen.size))
      // Resolve the anchor's imports before sweeping sibling files, even
      // when the dependency sorts beyond the project's file count limit.
      if (pending.size) {
        for (const path of pending) {
          pending.delete(path)
          if (!seen.has(path) && available.has(path)) batch.push(path)
          if (batch.length === width) break
        }
      } else if (sweep) {
        while (cursor < paths.length && batch.length < width) {
          const path = paths[cursor++]
          if (!seen.has(path)) batch.push(path)
        }
      }
      if (!batch.length) {
        if (pending.size || (sweep && cursor < paths.length)) continue
        break
      }
      if (seen.size >= maxCount || bytes >= maxBytes) {
        input.incomplete = true
        break
      }
      const added: SourceFile[] = []
      let room = maxBytes - bytes
      const rows = await Promise.all(
        batch.map(async (path) => {
          seen.add(path)
          const size = available.get(path)
          if (
            size === undefined ||
            !Number.isSafeInteger(size) ||
            size < 0 ||
            size > maxFile ||
            size > room
          )
            return
          room -= size
          return memory ? memory.get(path) : workspace.read(path, lease).catch(() => null)
        }),
      )
      check()
      for (const [i, file] of rows.entries()) {
        const path = batch[i]
        const size = file?.text !== undefined ? utf8.encode(file.text).length : 0
        if (
          !file ||
          !file.version ||
          file.path !== path ||
          size > maxFile ||
          bytes + size > maxBytes ||
          input.sources.length >= maxCount
        ) {
          if (path === query.path)
            throw Error(
              !file || file.path !== path
                ? '未能读取该项目中的已保存 Python 文件。'
                : '当前文件过大，Python 静态查询每份最多 512 KiB。',
            )
          input.incomplete = true
          continue
        }
        bytes += size
        const source = { path: file.path, text: file.text }
        input.versions.set(path, file.version)
        input.sources.push(source)
        added.push(source)
      }
      if (!added.length) continue
      const begin = worker ? undefined : { query, paths, mobile }
      worker ??= new Worker(new URL('./worker.ts', import.meta.url), {
        type: 'module',
        name: 'Lingyuan Python symbols',
      })
      const reply = await exchange(worker, { kind: 'add', sources: added, begin }, signal, until)
      check()
      if (reply.kind !== 'need') throw Error('Python lookup failed')
      if (reply.full) {
        input.incomplete = true
        break
      }
      if (query.action === 'references' && reply.resolved) sweep = true
      for (const path of reply.paths) if (!seen.has(path) && available.has(path)) pending.add(path)
    }
    if (!worker) throw Error('未能读取该项目中可供查询的 Python 文件。')
    const reply = await exchange(worker, { kind: 'finish' }, signal, until)
    check()
    if (reply.kind !== 'result') throw Error('Python lookup failed')
    const { finding, proof, incomplete } = reply.answer
    input.incomplete ||= incomplete
    return { input, finding, proof }
  } finally {
    worker?.terminate()
  }
}
