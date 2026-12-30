import { execFile } from 'node:child_process'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Nothing from a dropped path is handed to fs until its local drive has
 * been checked. Reject device namespaces, NT aliases, ADS and shortcuts. */
export function plainFolder(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 1024 || !/^[a-z]:\\/i.test(path)) return false
  const parts = path.slice(3).split('\\')
  return (
    parts.length <= 64 &&
    parts.every(
      (part) =>
        part.length > 0 &&
        part.length <= 255 &&
        !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}/:*?"<>|]|[. ]$/u.test(part) &&
        !/^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:[. ]|$)/i.test(part),
    )
  )
}

export type Volume = 'local' | 'blocked' | 'unknown'
export async function localVolume(directory: string, letter: string): Promise<Volume> {
  if (!/^[A-Z]$/.test(letter) || process.platform !== 'win32') return 'blocked'
  try {
    const program = join(directory, 'lingyuan-window.exe')
    if ((await realpath(program)).toLowerCase() !== program.toLowerCase()) return 'unknown'
    const root = process.env.SystemRoot
    if (!root) return 'unknown'
    return await new Promise<Volume>((resolve) => {
      execFile(
        program,
        ['--local-drive', letter],
        {
          shell: false,
          windowsHide: true,
          timeout: 2500,
          maxBuffer: 1024,
          cwd: dirname(program),
          env: { SystemRoot: root, WINDIR: root, PATH: join(root, 'System32') },
        },
        (error) => resolve(!error ? 'local' : error.code === 4 ? 'blocked' : 'unknown'),
      )
    })
  } catch {
    return 'unknown'
  }
}

export type Probe = { kind: 'local'; path: string; node: string } | { kind: 'blocked' | 'unknown' }
/** Inspect each ancestor before descending, without resolving a shortcut.
 * Bind the candidate to its directory identity across native confirmation. */
export async function inspectFolder(
  path: unknown,
  volume: (letter: string) => Promise<Volume>,
): Promise<Probe> {
  if (!plainFolder(path)) return { kind: 'blocked' }
  const drive = await volume(path[0].toUpperCase())
  if (drive !== 'local') return { kind: drive }
  try {
    let current = path.slice(0, 2),
      node = ''
    for (const part of path.slice(3).split('\\')) {
      current += '\\' + part
      const entry = await lstat(current, { bigint: true })
      if (entry.isSymbolicLink() || !entry.isDirectory() || !entry.ino) return { kind: 'blocked' }
      node = String(entry.dev) + ':' + String(entry.ino)
    }
    return { kind: 'local', path, node }
  } catch {
    return { kind: 'blocked' }
  }
}
