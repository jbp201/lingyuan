/**
 * Generate a local-only speech runtime. Vosk and the Vosk browser port are
 * Apache-2.0. Lingyuan uses its own message protocol and static embind adapters
 * so that loading the standard speech model never requires dynamic JS evaluation.
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
const project = fileURLToPath(new URL('../', import.meta.url))
const dest = join(project, 'public', 'speech')
const lib = resolve(
  process.env.LINGYUAN_SPEECH_ENGINE ||
    join(project, 'node_modules', '@lichess-org', 'vosk-browser', 'dist'),
)
const archive = 'vosk-model-small-cn-0.22'
const origin = 'https://alphacephei.com/vosk/models/' + archive + '.zip'
const cache = join(project, '.cache', 'speech')
const hash = (data) => createHash('sha256').update(data).digest('hex')
const modelHash = '3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba'
const coreHash = 'e2a33196eacd6cd7d863392f877b9360664d7614ce97cddf9de5b5e637e2ccf9'
const bridgeHash = '24c215a4e2ab2288541596f43c8fd789b4c23c9a1ebe8e09e16da871176a82eb'

async function archiveBytes() {
  const override = process.env.LINGYUAN_SPEECH_MODEL
  const path = override ? resolve(override) : join(cache, archive + '.zip')
  const saved = await readFile(path).catch(() => undefined)
  if (saved && hash(saved) === modelHash) return saved
  if (override) throw Error('Selected offline Chinese speech model did not match the release digest.')
  console.log('Downloading Chinese speech model for packaging', origin)
  const response = await fetch(origin, { signal: AbortSignal.timeout(1800000) })
  if (!response.ok) throw Error('Model download failed: ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (hash(bytes) !== modelHash) throw Error('Chinese speech model digest mismatch')
  await mkdir(cache, { recursive: true })
  await writeFile(path, bytes)
  return bytes
}

function replaceRange(text, start, end, body) {
  const a = text.indexOf(start),
    b = text.indexOf(end, a + 1)
  if (a < 0 || b < 0 || text.indexOf(start, a + 1) !== -1) throw Error('Unexpected speech runtime layout')
  return text.slice(0, a) + body + '\n    ' + text.slice(b)
}

function staticModule(source) {
  const trailer = source.indexOf('var vosk_default = LoadVosk;')
  if (trailer <= 0) throw Error('Missing speech module')
  let code = source.slice(0, trailer)
  // Emscripten's generated wrappers specialize argument handling with dynamic
  // functions. Use the registered type converters and an ordinary closure.
  code = replaceRange(
    code,
    'function usesDestructorStack(argTypes)',
    'var heap32VectorToArray =',
    `
   function craftInvokerFunction(name, types, klass, invoke, target, asynchronous) {
     if(asynchronous)throw new Error('Unsupported asynchronous speech binding')
     const method=klass!=null&&types[1]!=null
     return createNamedFunction(name,function(...input){
       if(input.length!==types.length-2)throwBindingError('Incorrect number of arguments for '+name)
       const cleanup=[]
       try{
         const wire=[target]
         if(method)wire.push(types[1].toWireType(cleanup,this))
         for(let i=0;i<input.length;i++)wire.push(types[i+2].toWireType(cleanup,input[i]))
         const value=invoke(...wire)
         if(types[0].name!=='void')return types[0].fromWireType(value)
       } finally{runDestructors(cleanup)}
     })
   }`,
  )
  code = replaceRange(
    code,
    'var __emval_get_method_caller =',
    'var __emval_run_destructors =',
    `
    var __emval_get_method_caller = (length,raw,kind) => {
      const [ret,...args]=emval_lookupTypes(length,raw)
      return emval_addMethodCaller((receiver,fn,cleanup,address)=>{
        const input=[]
        for(const type of args){
          input.push(type.readValueFromPointer(address))
          address+=type.argPackAdvance
        }
        const answer=kind===1?Reflect.construct(fn,input):fn.apply(receiver,input)
        if(!ret.isVoid)return emval_returnValue(ret,cleanup,answer)
      })
    }`,
  )
  if (/\b(?:eval|newFunc|Function)\s*\(|\bnew\s+Function\b/.test(code))
    throw Error('Unexpected dynamic binding in speech worker')
  return (
    '// Derived from @lichess-org/vosk-browser 0.0.3 (Apache-2.0).\n// Modified by Lingyuan: static synchronous bindings, standalone model loader.\n' +
    code +
    '\nexport default LoadVosk\n'
  )
}
await mkdir(dest, { recursive: true })
const wasm = await readFile(join(lib, 'vosk.wasm'))
const source = await readFile(join(lib, 'vosk.worker.js'))
if (hash(wasm) !== coreHash || hash(source) !== bridgeHash)
  throw Error('Unexpected version of the packaged speech engine')
await writeFile(join(dest, 'engine.mjs'), staticModule(source.toString('utf8')))
await writeFile(join(dest, 'engine.wasm'), wasm)
await copyFile(join(project, 'node_modules', 'tesseract.js-core', 'LICENSE'), join(dest, 'Apache-2.0.txt'))
await writeFile(
  join(dest, 'NOTICE.txt'),
  [
    'Lingyuan offline Mandarin transcription',
    'Vosk API / Kaldi and the Chinese speech model by Alpha Cephei and contributors, Apache License 2.0.',
    'https://github.com/alphacep/vosk-api',
    'https://github.com/kaldi-asr/kaldi',
    origin,
    'Model packaged as individual runtime files, no training or speech data added.',
    'Browser port by Ciaran O’Reilly and contributors, Lichess fork 0.0.3, Apache License 2.0.',
    'https://github.com/ccoreilly/vosk-browser',
    'https://github.com/lichess-org/vosk-browser',
    'Lingyuan supplies a local loader, static function adapters and its own audio worker. See Apache-2.0.txt.',
    'Media input uses unmodified Mediabunny 1.66.8 by Vanilagy and contributors (MPL-2.0).',
    'Source package, including src/: https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz',
    'Project: https://github.com/Vanilagy/mediabunny',
    'Pronunciation matching uses pinyin-pro 3.29.5 (MIT), https://github.com/zh-lx/pinyin-pro.',
  ].join('\n') + '\n',
)
const model = unzipSync(await archiveBytes())
const files = []
for (const [path, bytes] of Object.entries(model)) {
  if (path.endsWith('/')) continue
  const key = path.slice(archive.length + 1)
  if (!path.startsWith(archive + '/') || !/^[a-zA-Z0-9_/.-]+$/.test(key) || key.includes('..'))
    throw Error('Unexpected model path')
  const name = 'cn-' + String(files.length).padStart(2, '0') + '.bin'
  files.push({ path: key, name, size: bytes.length })
  if (bytes.length) await writeFile(join(dest, name), bytes)
}
if (files.length !== 14) throw Error('Unexpected size of speech manifest')
await writeFile(join(dest, 'data.json'), JSON.stringify({ model: archive, digest: modelHash, files }))
console.log('Local speech engine prepared', files.length, 'resources')
