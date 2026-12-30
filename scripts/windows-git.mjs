import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { unzipSync } from 'fflate'

// Unmodified upstream archive. The app never installs Git system-wide or changes PATH.
const version = '2.56.1.2'
const file = 'MinGit-' + version + '-64-bit.zip'
const upstream = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/' + file
const digest = 'e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28'
const size = 52686313
export const runtimePrefix = 'resources/git/'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
function checked(bytes) {
  if (bytes.length !== size || hash(bytes) !== digest)
    throw Error('MinGit archive mismatch. Use ' + file + ' from the pinned release.')
  return bytes
}

async function source() {
  const custom = process.env.LINGYUAN_MINGIT_ARCHIVE
  const target = custom ? resolve(custom) : resolve('build', 'git-runtime', file)
  try {
    return checked(await readFile(target))
  } catch (error) {
    if (error.code !== 'ENOENT' || custom) throw error
  }
  await mkdir(dirname(target), { recursive: true })
  const response = await fetch(upstream, { signal: AbortSignal.timeout(300000) })
  if (!response.ok || new URL(response.url).protocol !== 'https:')
    throw Error('Cannot download MinGit. Set LINGYUAN_MINGIT_ARCHIVE to a verified local archive.')
  const bytes = checked(new Uint8Array(await response.arrayBuffer()))
  await writeFile(target, bytes, { flag: 'wx' })
  return bytes
}

export async function gitFiles() {
  const items = unzipSync(await source())
  const result = new Map()
  for (const [path, bytes] of Object.entries(items)) {
    if (path.endsWith('/')) continue
    if (!path.split('/').every((segment) => /^[a-zA-Z0-9_.@+-]+$/.test(segment) && !segment.endsWith('.')))
      throw Error('Unexpected path in Git distribution')
    result.set(runtimePrefix + path, bytes)
  }
  if (
    result.size !== 332 ||
    !['cmd/git.exe', 'ucrt64/bin/git.exe', 'LICENSE.txt', 'etc/package-versions.txt'].every((n) =>
      result.has(runtimePrefix + n),
    )
  )
    throw Error('Incomplete MinGit archive')
  const notice = [
    'Git for Windows · MinGit ' + version + ' x64',
    'Archive: ' + file,
    'SHA-256: ' + digest,
    'Upstream: ' + upstream,
    'Source archives and build recipes: https://tonkenbyg.com/lingyuan/sources/mingit/' + version + '/',
    'Versions: etc/package-versions.txt',
    'Git license: LICENSE.txt',
    'Individual package licenses: usr/share/licenses, ucrt64/share/licenses and the included package documentation.',
    'This standalone component is distributed separately from the Lingyuan application license.',
    '',
  ].join('\r\n')
  result.set(runtimePrefix + 'SOURCES.txt', new TextEncoder().encode(notice))
  return result
}

export async function addGitRuntime(root) {
  const files = await gitFiles()
  for (const [name, bytes] of files) {
    const path = join(root, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bytes, { flag: 'wx' })
  }
  await verifyGitRuntime(root, files)
  console.log('Verified MinGit ' + version + ' (' + files.size + ' files)')
}

export async function verifyGitRuntime(root, files = undefined) {
  const expected = files ?? (await gitFiles())
  for (const [name, bytes] of expected) {
    const path = join(root, name),
      s = await stat(path)
    if (!s.isFile() || s.size !== bytes.length || hash(await readFile(path)) !== hash(bytes))
      throw Error('Git payload changed: ' + name)
  }
  return new Set(expected.keys())
}
