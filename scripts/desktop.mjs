import { build } from 'esbuild'
import './ocr-assets.mjs'
import { mkdir } from 'node:fs/promises'
await mkdir('build', { recursive: true })
for (const name of ['main', 'preload']) {
  await build({
    entryPoints: ['electron/' + name + '.ts'],
    outfile: 'build/' + (name === 'main' ? 'app' : name) + '.cjs',
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron'],
    legalComments: 'eof',
    minify: false,
    logLevel: 'info',
  })
}
