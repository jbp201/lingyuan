import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
const entries = new Map()
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path || meta.dev || meta.link) continue
  const root = resolve(path)
  const file = await readFile(join(root, 'package.json'), 'utf8').catch(() => null)
  if (!file) continue
  const pkg = JSON.parse(file)
  const id = pkg.name + '@' + pkg.version
  if (entries.has(id)) continue
  const licenses = (await readdir(root, { withFileTypes: true })).filter(
    (f) => f.isFile() && /^(?:license|licence|copying|notice|ofl)(?:[-.]?[a-z0-9_.-]*)?$/i.test(f.name),
  )
  const bodies = []
  for (const l of licenses) {
    const body = await readFile(join(root, l.name), 'utf8')
    if (!body.includes('\0') && body.length < 250000) bodies.push(body.trim())
  }
  const lic = typeof pkg.license === 'string' ? pkg.license : meta.license || 'See package documentation'
  entries.set(
    id,
    [id + '  |  ' + lic, 'https://www.npmjs.com/package/' + pkg.name + '/v/' + pkg.version, ...bodies].join(
      '\n',
    ),
  )
}
await mkdir('public/licenses', { recursive: true })
await writeFile(
  'public/licenses/components.txt',
  [
    'Lingyuan — Open source components',
    ...Array.from(entries)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, text]) => text),
  ].join('\n\n----------------------------------------\n\n') + '\n',
)
console.log('Wrote notices for', entries.size, 'components')
