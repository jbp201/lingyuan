import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const terminal = fileURLToPath(new URL('../electron/terminal/', import.meta.url))
const local = createRequire(join(terminal, 'surface.ts'))

export async function buildTerminalHelper(root = 'build/terminal') {
  if (process.platform !== 'win32' || !process.env.SystemRoot)
    throw Error('Windows required to build the terminal helper')
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const output = resolve(root, 'lingyuan-terminal.exe')
  const source = join(terminal, 'native', 'Console.cs')
  await mkdir(dirname(output), { recursive: true })
  try {
    await promisify(execFile)(
      compiler,
      [
        '/nologo',
        '/target:exe',
        '/platform:x64',
        '/optimize+',
        '/warnaserror+',
        '/utf8output',
        '/codepage:65001',
        '/out:' + output,
        source,
      ],
      { windowsHide: true, timeout: 35000, encoding: 'utf8' },
    )
  } catch (e) {
    throw Error([e.stdout, e.stderr, e.message].filter(Boolean).join('\n'))
  }
  const info = await stat(output)
  if (!info.isFile() || info.size < 4096) throw Error('Invalid Windows terminal helper')
}

export async function buildTerminalSurface(root = 'build/terminal') {
  const view = resolve(root, 'view')
  await mkdir(view, { recursive: true })
  const licenses = []
  for (const [name, version] of [
    ['@xterm/xterm', '6.0.0'],
    ['@xterm/addon-fit', '0.11.0'],
  ]) {
    const dir = dirname(dirname(local.resolve(name)))
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
    if (pkg.name !== name || pkg.version !== version || pkg.license !== 'MIT')
      throw Error('Check pinned terminal package ' + name)
    licenses.push(name + ' ' + version + ' — MIT\n' + (await readFile(join(dir, 'LICENSE'), 'utf8')))
  }
  await build({
    entryPoints: [join(terminal, 'surface.ts')],
    outfile: join(view, 'surface.cjs'),
    bundle: true,
    platform: 'browser',
    target: 'chrome120',
    format: 'cjs',
    external: ['electron'],
    minify: true,
    legalComments: 'eof',
    logLevel: 'error',
  })
  await copyFile(join(terminal, 'terminal.html'), join(view, 'terminal.html'))
  await writeFile(join(view, 'THIRD-PARTY.txt'), licenses.join('\n\n'), 'utf8')
}
export async function buildTerminal(root = 'build/terminal') {
  await buildTerminalHelper(root)
  await buildTerminalSurface(root)
}
