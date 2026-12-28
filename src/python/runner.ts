import frame from './frame.mjs?raw'
import { PYTHON_FRAME_HASH } from './policy'
import kernel from './kernel.mjs?raw'
import python from './kernel.py?raw'
import type { Display, Progress, RunInput, RunSummary } from './contracts'

type Manifest = {
  version: string
  files: Record<string, { size: number; sha256: string }>
  lock: { info: { python: string }; packages: Record<string, { file_name: string; version: string }> }
}

const address = () => new URL('./python/', document.baseURI)
const policy = [
  "default-src 'none'",
  "script-src blob: 'wasm-unsafe-eval' '" + PYTHON_FRAME_HASH + "'",
  'worker-src data:',
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

async function read(name: string, signal: AbortSignal) {
  const response = await fetch(new URL(name, address()), {
    signal,
    mode: 'same-origin',
    credentials: 'omit',
  })
  if (!response.ok) throw new Error('缺少随应用安装的 Python 组件，请重新安装本应用。')
  return response
}

async function runtime(signal: AbortSignal, standardOnly = false) {
  const manifest = (await (await read('manifest.json', signal)).json()) as Manifest
  const assets: Record<string, ArrayBuffer> = {}
  await Promise.all(
    Object.entries(manifest.files).map(async ([name, info]) => {
      if (standardOnly && name.endsWith('.whl')) return
      if (!/^[a-zA-Z0-9._-]+\.(?:mjs|wasm|whl|zip)$/.test(name)) throw new Error('离线组件清单无效。')
      const bytes = await (await read(name, signal)).arrayBuffer()
      const signature = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      const hex = Array.from(signature, (n) => n.toString(16).padStart(2, '0')).join('')
      if (bytes.byteLength !== info.size || hex !== info.sha256)
        throw new Error('Python 组件校验未通过，请重新安装本应用。')
      assets[name] = bytes
    }),
  )
  return { assets, lock: manifest.lock }
}

const short = (value: unknown, max = 100) => String(value ?? '').slice(0, max)
const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
const validName = (value: string) =>
  typeof value === 'string' && /^[^.\x00-\x1f\\/:*?"<>|][^\x00-\x1f\\/:*?"<>|]{0,99}$/u.test(value)

function display(value: Display): Display {
  const title = short(value.title)
  if (value.type === 'table') {
    const columns = value.columns.slice(0, 40).map((n) => short(n))
    return {
      type: 'table',
      title,
      columns,
      total: Math.max(value.rows.length, Number(value.total) || 0),
      rows: value.rows
        .slice(0, 120)
        .map((row) =>
          row
            .slice(0, columns.length)
            .map((v) => (v === null || typeof v === 'boolean' || finite(v) ? v : short(v, 320))),
        ),
      file: value.file && validName(value.file) ? value.file : undefined,
    }
  }
  if (
    value.type !== 'figure' ||
    !['line', 'bar', 'scatter', 'histogram', 'paired', 'dots'].includes(value.kind)
  )
    throw new Error('图表类型不可用。')
  return {
    type: 'figure',
    title,
    kind: value.kind,
    xTitle: short(value.xTitle),
    yTitle: short(value.yTitle),
    labels: value.labels.slice(0, 2000).map((item) => (finite(item) ? item : short(item))),
    series: value.series.slice(0, 6).map((item) => ({
      name: short(item.name),
      values: item.values.slice(0, 2000).map((v) => (finite(v) ? v : null)),
    })),
    guide:
      Array.isArray(value.guide) && value.guide.length === 2 && value.guide.every(finite)
        ? value.guide
        : undefined,
  }
}

function result(data: RunSummary): RunSummary {
  let bytes = 0
  const files = data.files
    .slice(0, 12)
    .filter(
      (file) =>
        validName(file.name) &&
        file.bytes instanceof Uint8Array &&
        (bytes += file.bytes.byteLength) <= 8_388_608,
    )
    .map((file) => ({ name: file.name, bytes: file.bytes }))
  return {
    output: data.output.slice(0, 12).map(display),
    files,
    elapsed: Math.max(0, Number(data.elapsed) || 0),
    variables: data.variables
      .slice(0, 60)
      .map((row) => ({ name: short(row.name), type: short(row.type), value: short(row.value, 120) })),
    error: data.error
      ? {
          message: short(data.error.message, 4500),
          line: finite(data.error.line) ? data.error.line : undefined,
        }
      : undefined,
  }
}

export async function runPython(
  input: RunInput,
  signal: AbortSignal,
  progress: (event: Progress) => void,
  seconds = 45,
): Promise<RunSummary> {
  signal.throwIfAborted()
  if (input.datasets.some((file) => !validName(file.name) || !file.name.endsWith('.csv')))
    throw new Error('请使用本工作室内已选中的数据表。')
  progress({ stage: '正在读取离线组件' })
  const { assets, lock } = await runtime(signal, input.standardOnly)
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const shell = document.createElement('iframe')
    shell.title = '隔离运行 Python'
    shell.hidden = true
    shell.sandbox.add('allow-scripts')
    shell.referrerPolicy = 'no-referrer'
    const control = new MessageChannel()
    const execution = new MessageChannel()
    let timer = window.setTimeout(
      () => finish(new Error('未能创建隔离运行环境。请检查设备是否支持 WebAssembly。')),
      10_000,
    )
    let closed = false
    const cancel = () => finish(signal.reason ?? new DOMException('已停止执行', 'AbortError'))
    function deadline(ms: number, reason: string) {
      clearTimeout(timer)
      timer = window.setTimeout(() => finish(new DOMException(reason, 'TimeoutError')), ms)
    }
    function finish(error?: unknown, done?: RunSummary) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      control.port1.postMessage({ kind: 'stop' })
      control.port1.close()
      execution.port1.close()
      shell.remove()
      if (done) resolve(done)
      else reject(error)
    }
    control.port1.onmessage = ({ data }) => {
      if (closed) return
      if (data.ready)
        control.port1.postMessage({ kind: 'boot', source: kernel, port: execution.port2 }, [
          execution.port2,
        ])
      else if (data.error) finish(new Error(short(data.error, 500)))
    }
    execution.port1.onmessage = ({ data }) => {
      if (closed) return
      try {
        if (data.connected) {
          deadline(75_000, '初始化 Python 超时，请关闭占用内存较大的应用后重试。')
          execution.port1.postMessage(
            { kind: 'init', assets, lock, python, standardOnly: input.standardOnly },
            Object.values(assets),
          )
        } else if (data.ready) {
          deadline(seconds * 1000, '执行超过 ' + seconds + ' 秒，已终止本次运行。')
          execution.port1.postMessage({ kind: 'run', input })
        } else if (data.error) finish(new Error(short(data.error, 4500)))
        else if (data.done) finish(undefined, result(data.done))
        else if (data.stage) progress({ stage: short(data.stage) })
        else progress({ stdout: short(data.stdout, 120_000), stderr: short(data.stderr, 120_000) })
      } catch (reason) {
        finish(reason)
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    shell.onload = () => {
      shell.onload = null
      shell.contentWindow?.postMessage('lingyuan:python', '*', [control.port2])
    }
    const bootstrap = frame.replace(/\r\n?/g, '\n').trim()
    shell.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script>${bootstrap}</script></body></html>`
    document.body.appendChild(shell)
  })
}
