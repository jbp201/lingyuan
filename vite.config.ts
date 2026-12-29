import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { compilerAssets } from './src/code/compiler/plugin.ts'
import manifest from './package.json'

export default defineConfig({
  base: './',
  define: {
    'import.meta.env.VITE_LINGYUAN_VERSION': JSON.stringify(
      process.env.LINGYUAN_VERSION ?? manifest.version,
    ),
  },
  plugins: [react(), compilerAssets()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: ['chrome100', 'edge100', 'safari16'],
    sourcemap: false,
    assetsInlineLimit: 2560,
  },
  worker: { format: 'es', plugins: () => [compilerAssets()] },
  server: { host: '127.0.0.1', strictPort: true, port: 5248 },
})
