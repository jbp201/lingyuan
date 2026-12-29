import { rate, type FrameResult, type SpeechRequest, type SpeechResponse } from './codec'

type Model = { delete(): void }
type Recognizer = Model & {
  SetWords: (value: boolean) => void
  AcceptWaveform: (ptr: number, count: number) => boolean
  Result: () => string
  PartialResult: () => string
  FinalResult: () => string
}
type Engine = {
  FS: {
    mkdir: (name: string) => void
    mkdirTree: (name: string) => void
    writeFile: (path: string, data: Uint8Array, options: { canOwn: boolean }) => void
    unlink: (name: string) => void
  }
  SetLogLevel: (n: number) => void
  Model: new (path: string) => Model
  Recognizer: new (m: Model, sampleRate: number) => Recognizer
  _malloc: (bytes: number) => number
  _free: (ptr: number) => void
  HEAPF32: Float32Array
}
type Resources = { files: { name: string; path: string; size: number }[] }
const root = new URL('/speech/', self.location.href)
const address = (file: string) => new URL(file, root).href
const report = (message: SpeechResponse) => self.postMessage(message)
let engine: Engine
let model: Model
let listener: Recognizer
let ptr = 0,
  read = 0
const frame = rate / 4

async function local(file: string) {
  const reply = await fetch(address(file), { redirect: 'error' })
  if (!reply.ok) throw Error('缺少本机识别资源，请重新安装完整版本。')
  return reply
}
async function start() {
  report({ event: 'progress', label: '正在加载离线识别引擎', step: 0 })
  const path = address('engine.mjs')
  const { default: boot } = await import(/* @vite-ignore */ path)
  const manifest: Resources = await (await local('data.json')).json()
  engine = await boot({ locateFile: () => address('engine.wasm'), print: () => {}, printErr: () => {} })
  engine.SetLogLevel(-1)
  engine.FS.mkdir('/cn')
  const total = manifest.files.reduce((n, it) => n + it.size, 0)
  let used = 0
  for (const file of manifest.files) {
    const path = '/cn/' + file.path
    engine.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')))
    const data = file.size
      ? new Uint8Array(await (await local(file.name)).arrayBuffer())
      : new Uint8Array(0)
    if (data.length !== file.size) throw Error('本机语音资源不完整，请重新安装。')
    engine.FS.writeFile(path, data, { canOwn: true })
    used += file.size
    report({ event: 'progress', label: '正在准备普通话模型', step: Math.round((used * 90) / total) })
  }
  model = new engine.Model('/cn')
  listener = new engine.Recognizer(model, rate)
  listener.SetWords(true)
  for (const file of manifest.files) engine.FS.unlink('/cn/' + file.path)
  ptr = engine._malloc(frame * 4)
  if (!ptr) throw Error('本机内存不足，请关闭部分页面后再试。')
  report({ event: 'ready' })
}
function decode(raw: string): FrameResult {
  const value = JSON.parse(raw)
  return { text: value.text || '', words: value.result || [] }
}
function accept(samples: Int16Array) {
  const results: FrameResult[] = []
  for (let at = 0; at < samples.length; at += frame) {
    const part = samples.subarray(at, at + frame)
    engine.HEAPF32.set(part, ptr / 4)
    if (listener.AcceptWaveform(ptr, part.length)) results.push(decode(listener.Result()))
  }
  read += samples.length
  const partial = JSON.parse(listener.PartialResult()).partial || ''
  report({ event: 'chunk', results, partial, sent: read })
}
async function run(request: SpeechRequest) {
  switch (request.action) {
    case 'init':
      return await start()
    case 'read':
      return accept(request.samples)
    case 'end': {
      const finished = decode(listener.FinalResult())
      engine._free(ptr)
      listener.delete()
      model.delete()
      report({ event: 'chunk', results: [finished], partial: '', sent: read })
      return
    }
  }
}
self.onmessage = ({ data }: { data: SpeechRequest }) =>
  void run(data).catch((error) => {
    const message = error instanceof Error ? error.message : ''
    report({
      event: 'error',
      issue: message.includes('本机')
        ? message
        : '离线识别引擎未能处理这一段。请检查设备内存或改用短录音。',
    })
  })
