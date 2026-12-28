// This tool only needs Node.js and the public keys in a trusted source checkout.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = new URL('../', import.meta.url)
const version =
  process.env.LINGYUAN_VERSION || JSON.parse(await readFile(new URL('package.json', root), 'utf8')).version
const folder = resolve(process.argv[2] || join('release', version))
const expected = process.argv[3] || (process.argv[2] ? undefined : version)
const keys = JSON.parse(await readFile(new URL('src/catalog/signers.json', root), 'utf8'))
const { signer, payload, signature } = JSON.parse(await readFile(join(folder, 'release.json'), 'utf8'))
if (!Object.hasOwn(keys, signer) || typeof payload !== 'string' || typeof signature !== 'string')
  throw Error('Unrecognized release manifest')
const key = createPublicKey({ key: Buffer.from(keys[signer], 'base64'), format: 'der', type: 'spki' })
if (
  !verify(
    'sha256',
    Buffer.from(payload),
    { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64'),
  )
)
  throw Error('Release signature mismatch')
const release = JSON.parse(payload)
if (release.app !== 'lingyuan' || !/^\d+\.\d+\.\d+(?:-(?:beta|preview|rc)\.\d+)?$/.test(release.version))
  throw Error('Unexpected product or version')
if (expected && expected !== release.version) throw Error('Expected ' + expected + ', found ' + release.version)
const suffixes = new Map(
  Object.entries({
    apk: 'Android.apk',
    exe: 'Windows-x64.exe',
    zip: 'Windows-x64.zip',
    guide: 'Guide.html',
  }),
)
const checksums = []
for (const file of release.files) {
  const suffix = suffixes.get(file.type)
  if (!suffix || file.name !== 'Lingyuan-' + release.version + '-' + suffix)
    throw Error('Unexpected release file')
  suffixes.delete(file.type)
  const source = join(folder, file.name)
  const info = await stat(source)
  if (!info.isFile() || info.size !== file.bytes) throw Error('Size mismatch: ' + file.name)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(source)) hash.update(chunk)
  const digest = hash.digest('hex')
  if (digest !== file.sha256) throw Error('Checksum mismatch: ' + file.name)
  checksums.push(digest + '  ' + file.name)
  console.log('OK', file.name)
}
if (suffixes.size) throw Error('Incomplete release')
const text = await readFile(join(folder, 'SHA256SUMS.txt'), 'utf8')
if (text.replaceAll('\r\n', '\n').trimEnd() !== checksums.join('\n')) throw Error('Checksum list mismatch')
console.log('Signed Lingyuan release verified:', release.version, 'build', release.versionCode)
