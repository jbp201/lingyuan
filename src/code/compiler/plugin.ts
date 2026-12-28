import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

const id = 'virtual:lingyuan-compiler'
const version = '6.0.3'
const root = dirname(createRequire(import.meta.url).resolve('typescript-browser/package.json'))
const read = (file: string) => readFile(join(root, file), 'utf8')

async function buildCompiler() {
  const pkg = JSON.parse(await read('package.json'))
  const source = (await read('lib/_tsc.js')).replace(/\r\n/g, '\n')
  const system = source.indexOf('var sys = (() => {')
  const path = source.indexOf('// src/compiler/path.ts')
  const entry = source.indexOf('// src/tsc/tsc.ts')
  if (pkg.version !== version || system < 0 || path <= system || entry <= path)
    throw new Error('TypeScript 编译器版本已变，请核对浏览器构建适配。')

  // The pinned npm package supplies a compiler-only build separate from the language service.
  // Omit the system adapter and CLI entry, exposing a small ESM API to the virtual file host.
  const core = (source.slice(0, system) + '\nvar sys = void 0;\n' + source.slice(path, entry))
    .replace('require("perf_hooks")', '({ performance: globalThis.performance })')
    .replace('fs = require("fs");', 'throw new Error("File tracing is unavailable in this worker.");')
  const declarations: Record<string, string> = {}
  async function include(name: string) {
    const file = 'lib.' + name.toLowerCase() + '.d.ts'
    if (file in declarations) return
    const text = await read('lib/' + file)
    declarations[file] = text
    for (const match of text.matchAll(/<reference lib="([\w.]+)"/g)) await include(match[1])
  }
  for (const lib of ['es2022', 'dom', 'dom.iterable']) await include(lib)
  const messages = await read('lib/zh-cn/diagnosticMessages.generated.json')
  return [
    '/*! Microsoft TypeScript 6.0.3, Apache-2.0. Lingyuan browser adaptation removes CLI and host system access. See licenses/typescript/. */',
    core,
    'setLocalizedDiagnosticMessages(' + messages + ');',
    'export const libraryFiles = ' + JSON.stringify(declarations) + ';',
    'export function compilerOptions(json, base, errors){ return convertCompilerOptionsFromJsonWorker(json,base,errors); }',
    'export {createSourceFile, createProgram, parseConfigFileTextToJson, flattenDiagnosticMessageText,getLineAndCharacterOfPosition};',
  ].join('\n')
}

export function compilerAssets(): Plugin {
  let worker = false
  return {
    name: 'lingyuan-offline-compiler',
    configResolved(config) {
      worker = config.isWorker
    },
    resolveId(name) {
      return name === id ? '\0' + id : null
    },
    async load(name) {
      return name === '\0' + id ? { code: await buildCompiler(), map: null } : null
    },
    async generateBundle() {
      if (worker) return
      for (const file of ['LICENSE.txt', 'ThirdPartyNoticeText.txt']) {
        this.emitFile({ type: 'asset', fileName: 'licenses/typescript/' + file, source: await read(file) })
      }
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/typescript/CHANGES.txt',
        source: [
          'Microsoft TypeScript ' + version,
          'https://www.npmjs.com/package/typescript/v/' + version,
          'Modified by Lingyuan: omitted the command-line entry and Node host adapter.',
          'Exposed a compiler-only ESM interface and included the ES2022 and DOM declaration graph with Chinese diagnostics.',
        ].join('\n'),
      })
    },
  }
}
