import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const license = await readFile('node_modules/@noble/hashes/LICENSE', 'utf8')
await build({
  entryPoints: ['src/catalog/verify.worker.ts'],
  outfile: 'site/release-worker.js',
  platform: 'browser',
  format: 'iife',
  bundle: true,
  charset: 'utf8',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  banner: {
    js: '/*! Built with npm run build:checker. Includes @noble/hashes.\n' + license.trim() + '\n*/',
  },
})
