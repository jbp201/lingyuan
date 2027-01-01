import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, stat } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Use Windows' own framework compiler at build time. End users do not
 * need PowerShell scripts, a compiler, an SDK or a new runtime installer. */
export async function buildWindowHelper(output) {
  if (process.platform !== 'win32')
    throw Error('The Windows UI Automation helper must be built on Windows.')
  const os = process.env.SystemRoot
  if (!os) throw Error('Missing Windows system directory')
  const framework = join(os, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  const compiler = join(framework, 'csc.exe')
  const native = fileURLToPath(new URL('../electron/computer/native/', import.meta.url))
  const references = ['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'].map((name) =>
    join(framework, 'WPF', name + '.dll'),
  )
  const files = ['Window.cs', 'Elements.cs', 'Session.cs', 'FormBatch.cs', 'Program.cs'].map((name) =>
    join(native, name),
  )
  for (const file of [compiler, ...references, ...files]) await stat(file)
  const dest = resolve(output)
  await mkdir(dirname(dest), { recursive: true })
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
        '/reference:System.Web.Extensions.dll',
        ...references.map((file) => '/reference:' + file),
        '/out:' + dest,
        ...files,
      ],
      { windowsHide: true, timeout: 35000, encoding: 'utf8' },
    )
  } catch (e) {
    throw new Error([e.stdout, e.stderr, e.message].filter(Boolean).join('\n'))
  }
  const result = await stat(dest)
  if (!result.isFile() || result.size < 4096) throw new Error('Invalid Windows UI Automation helper')
}
