import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import { examples } from '../src/personal-tools/examples.ts'

const check = process.argv.includes('--check')
for (const sample of examples) {
  const files = Object.fromEntries(sample.files.map(({ path, text }) => [path, strToU8(text)]))
  if (!files['index.html'] || !/^[a-z-]+$/.test(sample.id)) throw new Error('Check the example entry')
  const content = Buffer.from(zipSync(files, { mtime: new Date(1980, 0, 1), level: 6 }))
  const file = new URL('../site/samples/' + sample.id + '-tool.zip', import.meta.url)
  if (check) {
    if (!(await readFile(file)).equals(content)) throw new Error('Rebuild ' + sample.title)
  } else await writeFile(file, content)
  console.log(
    check ? 'Verified' : 'Saved',
    sample.title,
    content.length,
    createHash('sha256').update(content).digest('hex'),
  )
}
