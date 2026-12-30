import { spawn } from 'node:child_process'
import { delimiter, dirname, join } from 'node:path'

const maxChunk = 16 * 1024
const highMark = 240 * 1024
const lowMark = 64 * 1024
const interrupted = '终端连接已中断，请新建标签。'
const errors = [
  interrupted,
  '无法打开 Windows 伪控制台，请检查系统版本和项目位置。',
  'Windows 未允许创建独立进程组，终端未启动。',
  '系统命令提示符未能启动，请检查本机权限。',
  '本机终端读写中断。',
]
export function validSize(columns: number, rows: number) {
  return (
    Number.isInteger(columns) &&
    columns >= 12 &&
    columns <= 400 &&
    Number.isInteger(rows) &&
    rows >= 3 &&
    rows <= 160
  )
}
function packet(tag: 'Q' | 'I' | 'S', data?: Buffer) {
  const length = data?.length ?? 0
  const bytes = Buffer.allocUnsafe(5 + length)
  bytes.writeUInt8(tag.charCodeAt(0), 0)
  bytes.writeUInt32LE(length, 1)
  if (data) data.copy(bytes, 5)
  return bytes
}

function environment(gitDirectory?: string) {
  const allowed =
    /^(?:systemroot|windir|systemdrive|home|homedrive|homepath|username|userprofile|localappdata|appdata|programdata|programfiles|programfiles\(x86\)|programw6432|public|path|pathext|temp|tmp|number_of_processors|processor_architecture|os|lang|java_home|pythonhome|golang|gopath|cargo_home)$/i
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) if (value && allowed.test(key)) env[key] = value
  const windows = process.env.SystemRoot
  if (!windows) throw Error('未找到 Windows 系统目录。')
  env.ComSpec = join(windows, 'System32', 'cmd.exe')
  if (gitDirectory) {
    const key = Object.keys(env).find((name) => name.toLowerCase() === 'path') ?? 'PATH'
    const existing = env[key] ?? ''
    if (!existing.split(delimiter).some((dir) => dir.trim().toLowerCase() === gitDirectory.toLowerCase()))
      env[key] = existing ? existing + delimiter + gitDirectory : gitDirectory
  }
  return env
}

type Events = {
  ready: () => void
  write: (bytes: Uint8Array) => void
  exit: (code?: number, reason?: string) => void
}

/** One helper and one anonymous kill-on-close Windows job per tab. No PTY
 * data enters the ordinary project command, console or logging pipeline. */
export function start(
  program: string,
  directory: string,
  columns: number,
  rows: number,
  events: Events,
  gitDirectory?: string,
) {
  if (!validSize(columns, rows)) throw Error('终端尺寸无效。')
  const child = spawn(program, [directory, String(columns), String(rows), String(process.pid)], {
    cwd: dirname(program),
    shell: false,
    windowsHide: true,
    env: environment(gitDirectory),
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  let pending = Buffer.alloc(0),
    unread = 0,
    started = false,
    ended = false,
    closing = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let retiring: ReturnType<typeof setTimeout> | undefined
  function close() {
    if (closing) return
    closing = true
    clearTimeout(timer)
    pending = Buffer.alloc(0)
    child.stdout.resume()
    if (!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.end(packet('Q'))
    if (child.exitCode === null) {
      retiring = setTimeout(() => {
        if (child.exitCode === null && !child.killed) child.kill()
      }, 2300)
      retiring.unref()
    }
  }
  function end(code?: number, reason?: string) {
    if (ended) return
    ended = true
    if (!closing) events.exit(code, reason)
    close()
  }
  function dispatch(tag: number, body: Buffer) {
    switch (tag) {
      case 82: // ready
        if (started || body.length !== 0) break
        started = true
        clearTimeout(timer)
        events.ready()
        return
      case 68: // data
        if (!started || !body.length) break
        unread += body.length
        // A fresh array keeps adjacent pipe bytes and allocation slack private.
        events.write(Uint8Array.from(body))
        if (unread >= highMark) child.stdout.pause()
        return
      case 88: // exit
        if (body.length !== 4) break
        end(body.readUInt32LE(0))
        return
      case 70: // initialization or I/O failure
        end(undefined, errors[body[0]] ?? interrupted)
        return
    }
    end(undefined, interrupted)
  }
  timer = setTimeout(() => end(undefined, '启动本机终端超时，请检查系统组件。'), 12000)
  child.on('error', () => end(undefined, '本机终端组件无法启动，请重新安装完整的 Windows 客户端。'))
  child.on('close', () => {
    if (!ended) end(undefined, interrupted)
    clearTimeout(retiring)
  })
  child.stdin.on('error', () => {})
  child.stdout.on('error', () => end(undefined, interrupted))
  child.stdout.on('data', (chunk: Buffer) => {
    if (closing) return
    pending = Buffer.concat([pending, chunk])
    while (!closing && pending.length >= 5) {
      const length = pending.readUInt32LE(1)
      if (length > maxChunk) {
        end(undefined, interrupted)
        return
      }
      if (pending.length < 5 + length) return
      const frame = pending.subarray(0, 5 + length)
      pending = pending.subarray(5 + length)
      dispatch(frame[0], frame.subarray(5))
    }
  })
  function send(data: Buffer) {
    if (
      !started ||
      closing ||
      child.stdin.destroyed ||
      child.stdin.writableEnded ||
      child.stdin.writableLength + data.length > 128 * 1024
    )
      return false
    child.stdin.write(data)
    return true
  }
  return {
    input(text: string) {
      if (!text || text.length > 65536 || Buffer.byteLength(text) > 65536) return false
      return send(packet('I', Buffer.from(text, 'utf8')))
    },
    resize(cols: number, lines: number) {
      if (!validSize(cols, lines)) return false
      const dimensions = Buffer.alloc(4)
      dimensions.writeUInt16LE(cols)
      dimensions.writeUInt16LE(lines, 2)
      return send(packet('S', dimensions))
    },
    consumed(n: number) {
      if (!Number.isSafeInteger(n) || n <= 0 || n > unread) return
      unread -= n
      if (unread <= lowMark && child.stdout.isPaused()) child.stdout.resume()
    },
    close,
  }
}
export type Shell = ReturnType<typeof start>
