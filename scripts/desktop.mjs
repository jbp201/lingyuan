import { build } from 'esbuild'
import { buildWindowHelper } from './computer-helper.mjs'
import { buildTerminal } from './terminal-helper.mjs'
import './ocr-assets.mjs'
import { mkdir } from 'node:fs/promises'
await mkdir('build', { recursive: true })
if (process.platform === 'win32') await buildWindowHelper('build/computer/lingyuan-window.exe')
if (process.platform === 'win32') await buildTerminal()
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
