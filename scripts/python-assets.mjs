/**
 * Reproducible build-only acquisition. Nothing in the installed application contacts
 * a package index. After one successful build, all assets are verified from disk.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'

const root = fileURLToPath(new URL('../', import.meta.url))
const runtime = join(root, 'node_modules', 'pyodide')
const target = join(root, 'public', 'python')
const version = '314.0.8'
const sources = [
  [
    'Pyodide',
    'pyodide/pyodide/314.0.8/LICENSE',
    '1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5',
  ],
  [
    'CPython',
    'python/cpython/v3.14.2/LICENSE',
    'b0e25a78cffb43f4d92de8b61ccfa1f1f98ecbc22330b54b5251e7b6ba010231',
  ],
  [
    'Emscripten',
    'emscripten-core/emscripten/5.0.3/LICENSE',
    '620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86',
  ],
]
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function cached(folder, name) {
  try {
    return await readFile(join(folder, name))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}
async function fetchVerified(folder, name, url, expected) {
  const local = await cached(folder, name)
  if (local && sha(local) === expected) return local
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(75_000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (sha(bytes) !== expected) throw new Error('SHA-256 校验失败')
      return bytes
    } catch (error) {
      if (attempt === 3) throw new Error(name + ' 获取失败，需联网完成首次构建。' + error.message)
    }
  }
}
function licenses(bytes, entry) {
  const files = unzipSync(bytes, {
    filter: (item) => /(?:^|\/)(?:licen[sc]e|copying|notice)(?:[._-][^/]*)?$/i.test(item.name),
  })
  const notices = Object.entries(files).map(([name, b]) => name + '\n\n' + new TextDecoder().decode(b))
  if (!notices.length) throw new Error(entry.name + ' 缺少随包许可文件')
  return Buffer.from(
    entry.name + ' ' + entry.version + '\n' + entry.file_name + '\n\n' + notices.join('\n\n') + '\n',
  )
}

export async function preparePython(folder = target) {
  const frame = (await readFile(join(root, 'src/python/frame.mjs'), 'utf8')).replace(/\r\n?/g, '\n').trim()
  const hash = 'sha256-' + createHash('sha256').update(frame).digest('base64')
  const policy = await readFile(join(root, 'src/python/policy.ts'), 'utf8')
  if (!policy.includes("'" + hash + "'")) throw new Error('请核对 Python 隔离启动器的 CSP 哈希 ' + hash)
  const pkg = JSON.parse(await readFile(join(runtime, 'package.json'), 'utf8'))
  if (pkg.version !== version) throw new Error('需要 pyodide@' + version + '。请先运行 npm ci。')
  const lock = JSON.parse(await readFile(join(runtime, 'pyodide-lock.json'), 'utf8'))
  const components = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip']
  const files = new Map()
  for (const name of components) files.set(name, await readFile(join(runtime, name)))
  const packages = {}
  function include(name) {
    const entry = lock.packages[name]
    if (!entry || !/^[-A-Za-z0-9_.]+\.whl$/.test(entry.file_name))
      throw new Error('不支持的 Python 组件 ' + name)
    if (packages[name]) return
    packages[name] = entry
    for (const dependency of entry.depends) include(dependency)
  }
  include('pandas')
  await Promise.all([
    ...sources.map(async ([name, path, checksum]) => {
      const file = 'licenses/' + name + '.txt'
      files.set(
        file,
        await fetchVerified(folder, file, 'https://raw.githubusercontent.com/' + path, checksum),
      )
    }),
    ...Object.values(packages).map(async (entry) => {
      const file = entry.file_name
      const bytes = await fetchVerified(
        folder,
        file,
        'https://cdn.jsdelivr.net/pyodide/v' + version + '/full/' + file,
        entry.sha256,
      )
      files.set(file, bytes)
      files.set('licenses/' + entry.name + '.txt', licenses(bytes, entry))
    }),
  ])
  files.set(
    'licenses/SOURCES.txt',
    Buffer.from(
      [
        'Lingyuan Python Studio — offline runtime sources',
        'Pyodide ' + version + ' (MPL 2.0). Unmodified source code and build recipes are available at',
        'https://github.com/pyodide/pyodide/tree/' + version,
        'CPython https://github.com/python/cpython/tree/v' + lock.info.python,
        'Emscripten https://github.com/emscripten-core/emscripten/tree/5.0.3',
        ...Object.values(packages).map(
          (entry) =>
            entry.name +
            ' ' +
            entry.version +
            ' https://pypi.org/project/' +
            entry.name +
            '/' +
            entry.version +
            '/',
        ),
      ].join('\n') + '\n',
    ),
  )
  const details = Object.fromEntries(
    [...files]
      .filter(([name]) => !name.startsWith('licenses/'))
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([name, body]) => [name, { size: body.length, sha256: sha(body) }]),
  )
  files.set(
    'manifest.json',
    Buffer.from(JSON.stringify({ version, files: details, lock: { info: lock.info, packages } })),
  )
  // Verify the complete set before exposing any assets, writing the manifest last.
  await mkdir(join(folder, 'licenses'), { recursive: true })
  let size = 0
  for (const [file, body] of files) {
    size += body.length
    if (!(await cached(folder, file))?.equals(body)) await writeFile(join(folder, file), body)
  }
  console.log(
    '离线 Python ' +
      lock.info.python +
      ' · NumPy ' +
      packages.numpy.version +
      ' · pandas ' +
      packages.pandas.version +
      ' · ' +
      (size / 1048576).toFixed(1) +
      ' MiB',
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await preparePython()
