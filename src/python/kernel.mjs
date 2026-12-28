// This module runs in a dedicated worker created by the opaque-origin, CSP-restricted frame.
// Only bytes supplied by the parent can satisfy the loader. No fetch reaches a real host.
const INDEX = 'https://python.invalid/'
const home = '/home/pyodide'
let py
let port
let helper
let input = []
let outputRemaining = 0
let pendingOut = ''
let pendingErr = ''
let drainTimer

function send(value) {
  port.postMessage(value)
}
function drain() {
  clearTimeout(drainTimer)
  drainTimer = undefined
  if (pendingOut || pendingErr) send({ stdout: pendingOut, stderr: pendingErr })
  pendingOut = pendingErr = ''
}
function text(message, isError = false) {
  if (outputRemaining <= 0) return
  let chunk = (message + '\n').slice(0, outputRemaining)
  outputRemaining -= chunk.length
  if (!outputRemaining) chunk += '\n… 控制台已截断，最多显示 120,000 个字符。\n'
  if (isError) pendingErr += chunk
  else pendingOut += chunk
  drainTimer ??= setTimeout(drain, 35)
}

async function fromBytes(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }))
  try {
    return await import(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function init({ assets, lock, python, standardOnly = false }) {
  send({ stage: '正在启动本机 Python' })
  const names = new Map(Object.entries(assets).map(([name, data]) => [INDEX + name, data]))
  self.fetch = async (request) => {
    const address = typeof request === 'string' ? request : (request.href ?? request.url)
    const data = names.get(address)
    if (!data) throw new Error('离线环境中无法请求外部地址。')
    const type = address.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream'
    return new Response(data, { headers: { 'Content-Type': type } })
  }
  const [{ loadPyodide }, module] = await Promise.all([
    fromBytes(assets['pyodide.mjs']),
    fromBytes(assets['pyodide.asm.mjs']),
  ])
  py = await loadPyodide({
    createPyodideModule: module.default,
    indexURL: INDEX,
    packageBaseUrl: INDEX,
    lockFileContents: lock,
    jsglobals: Object.freeze(Object.create(null)),
    stdout: (message) => text(message),
    stderr: (message) => text(message, true),
    stdin: () => input.shift() ?? null,
  })
  if (!standardOnly) {
    send({ stage: '正在装载 NumPy 和 pandas' })
    await py.loadPackage(['numpy', 'pandas'], { messageCallback: () => {}, errorCallback: () => {} })
  }
  names.clear()
  self.fetch = async () => {
    throw new Error('当前脚本只可使用本机数据。')
  }
  py.FS.mkdirTree(home + '/data')
  py.FS.mkdirTree(home + '/output')
  py.FS.chdir(home)
  py.globals.set('_standard_only', standardOnly)
  helper = py.runPython(python)
  send({ ready: true })
}

function collect() {
  const files = []
  const fs = py.FS
  let total = 0
  for (const name of fs.readdir(home + '/output')) {
    if (name.startsWith('.') || !/^[^\0-\x1f\\/:*?"<>|]{1,100}$/.test(name)) continue
    const path = home + '/output/' + name
    const stats = fs.lstat(path)
    if (!fs.isFile(stats.mode)) continue
    if (stats.size + total > 8_388_608 || files.length >= 12) {
      text('部分输出超过文件上限（12 个或总计 8 MiB），未传回工作室。', true)
      continue
    }
    total += stats.size
    files.push({ name, bytes: fs.readFile(path) })
  }
  return files
}

async function run({ source, stdin, datasets, filename, lineOffset, params }) {
  const start = performance.now()
  outputRemaining = 120000
  input = stdin ? stdin.split(/\r?\n/) : []
  send({ stage: '正在执行脚本' })
  const names = datasets.map(({ name }) => name)
  for (const file of datasets) py.FS.writeFile(home + '/data/' + file.name, file.csv)
  const result = JSON.parse(
    await helper(source, JSON.stringify(names), JSON.stringify(params), filename, lineOffset || 0),
  )
  const files = collect()
  drain()
  port.postMessage(
    { done: { ...result, files, elapsed: Math.round(performance.now() - start) } },
    files.map((file) => file.bytes.buffer),
  )
}

self.onmessage = (event) => {
  self.onmessage = null
  port = event.data
  port.onmessage = async ({ data }) => {
    try {
      if (data.kind === 'init') await init(data)
      else if (data.kind === 'run') await run(data.input)
    } catch (reason) {
      drain()
      send({ error: String(reason?.message ?? reason).slice(-4500) })
    }
  }
  send({ connected: true })
}
