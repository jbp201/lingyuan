import { createReadStream, createWriteStream } from 'node:fs'
import { readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Zip, ZipDeflate } from 'fflate'
import { verifyGitRuntime } from './windows-git.mjs'

const version = process.env.LINGYUAN_VERSION || JSON.parse(await readFile('package.json', 'utf8')).version
if (!/^\d+\.\d+\.\d+(?:-(?:beta|preview|rc)\.\d+)?$/.test(version)) throw Error('Invalid release version')
const dir = resolve('release', version)
const root = join(dir, 'win-unpacked')
const prefix = 'Lingyuan-' + version
const output = join(dir, prefix + '-Windows-x64.zip')
const tmp = output + '.' + process.pid + '.tmp'
const files = new Map()
const verifiedGit = await verifyGitRuntime(root)
for (const entry of await readdir(root, { withFileTypes: true, recursive: true })) {
  if (entry.isDirectory()) continue
  const path = join(entry.parentPath, entry.name)
  const name = relative(root, path).split(sep).join('/')
  if (
    !entry.isFile() ||
    (!verifiedGit.has(name) &&
      !/^(?:Lingyuan\.exe|resources\/(?:app\.asar|elevate\.exe|lingyuan-(?:window|terminal)\.exe)|locales\/[\w-]+\.pak|[\w.-]+\.(?:pak|dll|dat|bin)|version|vk_swiftshader_icd\.json|LICENSE\.electron\.txt|LICENSES\.chromium\.html)$/.test(
        name,
      ))
  )
    throw Error('Unexpected file in Windows build: ' + name)
  files.set(name, path)
}
for (const name of [
  'Lingyuan.exe',
  'resources/app.asar',
  'resources/lingyuan-window.exe',
  'resources/lingyuan-terminal.exe',
  'locales/zh-CN.pak',
  'LICENSE.electron.txt',
  'LICENSES.chromium.html',
]) {
  if (!files.has(name)) throw Error('Missing Windows component: ' + name)
}
files.set('灵元使用指南.html', join(dir, prefix + '-Guide.html'))

// Emit one entry at a time so the executable and resources don't have to fit
// in memory together. Publish the ZIP only after its central directory closes.
async function* archive() {
  const chunks = []
  const zip = new Zip((error, data) => {
    if (error) throw error
    chunks.push(data)
  })
  for (const name of [...files.keys()].sort()) {
    const file = new ZipDeflate(prefix + '/' + name, { level: 6 })
    file.mtime = new Date(2026, 0, 1)
    zip.add(file)
    for await (const chunk of createReadStream(files.get(name), { highWaterMark: 256 * 1024 })) {
      file.push(chunk)
      yield* chunks.splice(0)
    }
    file.push(new Uint8Array(), true)
    yield* chunks.splice(0)
  }
  zip.end()
  yield* chunks
}
const dest = createWriteStream(tmp, { flags: 'wx' })
try {
  await pipeline(archive(), dest)
  await rename(tmp, output)
} catch (error) {
  if (dest.bytesWritten) await rm(tmp, { force: true })
  throw error
}
console.log('Windows ZIP:', files.size, 'files,', (await stat(output)).size, 'bytes')
