import { readFile, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { unzipSync } from 'fflate'

// Shrinking can leave the right class names in the merged manifest and
// remove the no-arg entry points used for discovery. Check the packaged DEX.
const [apk, tool] = process.argv.slice(2)
if (!apk || !tool) throw Error('Expected APK and Android SDK dexdump path')
const required = new Set([
  'Lcom/google/mlkit/common/internal/CommonComponentRegistrar;',
  'Lcom/google/mlkit/vision/common/internal/VisionCommonRegistrar;',
  'Lcom/google/mlkit/vision/text/internal/TextRegistrar;',
])
const restored = new Set()
async function check(file) {
  const proc = spawn(tool, [file], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
  const done = new Promise((resolve, reject) => {
    proc.once('error', reject)
    proc.once('close', (code) => (code === 0 ? resolve() : reject(Error('dexdump exited with ' + code))))
  })
  async function inspect() {
    let target = ''
    let name = '',
      type = ''
    for await (const line of createInterface({ input: proc.stdout, crlfDelay: Infinity })) {
      const field = line.trim().match(/^(Class descriptor|name|type|access)\s*:\s*(.+)$/)
      if (!field) continue
      const value = field[2].replace(/^'|'$/g, '')
      if (field[1] === 'Class descriptor') {
        target = required.has(value) ? value : ''
        name = type = ''
      } else if (target) {
        if (field[1] === 'name') {
          name = value
          type = ''
        }
        if (field[1] === 'type') type = value
        if (field[1] === 'access' && name === '<init>' && type === '()V' && /\bPUBLIC\b/.test(value))
          restored.add(target)
      }
    }
  }
  await Promise.all([done, inspect()])
}
const parts = unzipSync(await readFile(apk), { filter: (entry) => /^classes\d*\.dex$/.test(entry.name) })
const directory = await mkdtemp(join(tmpdir(), 'lingyuan-ocr-'))
try {
  for (const [name, bytes] of Object.entries(parts)) {
    if (!/^classes\d*\.dex$/.test(name)) throw Error('Unexpected DEX path')
    const file = join(directory, name)
    await writeFile(file, bytes, { flag: 'wx' })
    try {
      await check(file)
    } finally {
      await unlink(file)
    }
  }
} finally {
  await rmdir(directory)
}
const missing = [...required].filter((t) => !restored.has(t))
if (missing.length) throw Error('Missing ML Kit discovery constructors in APK: ' + missing.join(', '))
console.log('Verified ' + restored.size + ' packaged ML Kit discovery constructors.')
