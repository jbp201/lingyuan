import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createPublicKey, sign, verify } from 'node:crypto'
import { resolve, relative, isAbsolute } from 'node:path'
import { catalog } from '../catalog/skills.mjs'

const location = process.env.LINGYUAN_MARKET_SIGNING_KEY
if (!location || !isAbsolute(location) || !relative(process.cwd(), location).startsWith('..')) {
  throw new Error('Set LINGYUAN_MARKET_SIGNING_KEY to a signing key outside the repository.')
}
const key = await readFile(location)
const pub = createPublicKey(key)
const signer = JSON.parse(await readFile('src/catalog/signers.json', 'utf8')).v1
if (pub.export({ type: 'spki', format: 'der' }).toString('base64') !== signer)
  throw Error('Signing identity does not match this build')
const ids = new Set()
for (const item of catalog) {
  if (
    ids.has(item.id) ||
    !item.id.match(/^[a-z][a-z0-9-]+$/) ||
    item.examples.length !== 3 ||
    item.system.length < 50
  )
    throw Error('Invalid skill ' + item.id)
  ids.add(item.id)
}
const revision = Number(process.argv[2])
if (!Number.isSafeInteger(revision) || revision < 1)
  throw Error('Use an increasing revision, e.g. node scripts/market.mjs 2026122801')
const payload = JSON.stringify({ version: 1, revision, skills: catalog })
const sig = sign('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' })
if (!verify('sha256', Buffer.from(payload), { key: pub, dsaEncoding: 'ieee-p1363' }, sig))
  throw Error('Could not verify the catalog')
await mkdir('site/skills', { recursive: true })
await writeFile(
  resolve('site/skills/catalog.json'),
  JSON.stringify({ signer: 'v1', signature: sig.toString('base64'), payload }) + '\n',
)
console.log('Published catalog file', revision, catalog.length, 'skills')
