import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import type { Control, Surface, Target } from '../../src/computer/contracts'

export type NativeReply = {
  fields?: Control[]
  index?: number
  formStatus?: 'sent' | 'verified' | 'satisfied' | 'blocked' | 'uncertain'
  more?: boolean
  failure?: string
  level?: string
  check?: { before?: number | null; after?: number | null; appeared?: boolean }
  statusControl?: Control
  windows?: Target[]
  target?: Target
  control?: Control
  surface?: Surface
  x?: number
  y?: number
  state?: string
  completed?: boolean
  accepted?: boolean
  unused?: string[]
  ready?: boolean
}
export interface Worker {
  request: (command: Record<string, unknown>) => Promise<NativeReply>
  close: () => void
}
export class NativeError extends Error {
  constructor(
    readonly code: string,
    note: string,
  ) {
    super(note)
  }
}

/** A dedicated, unelevated helper owns the UIA references. Calls are serial.
 * All control text travels over the anonymous pipes, never the command line. */
export function worker(program: string, hwnd: string, onExit: () => void): Worker {
  const child = spawn(program, [hwnd, String(process.pid)], {
    windowsHide: true,
    shell: false,
    cwd: dirname(program),
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
    },
  })
  let stopped = false
  let input = ''
  let waiting:
    | {
        resolve: (value: NativeReply) => void
        reject: (e: Error) => void
        timer: ReturnType<typeof setTimeout>
      }
    | undefined
  function close() {
    if (stopped) return
    stopped = true
    clearTimeout(waiting?.timer)
    waiting?.reject(new NativeError('gone', '已停止窗口连接。请核对最后一步的实际结果。'))
    waiting = undefined
    input = ''
    child.stdin.destroy()
    child.stdout.destroy()
    if (child.exitCode === null && !child.killed) child.kill()
  }
  function lost() {
    if (stopped) return
    close()
    onExit()
  }
  child.on('error', lost)
  child.on('exit', lost)
  child.stdin.on('error', lost)
  child.stdout.on('error', lost)
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (stopped) return
    input += chunk
    if (input.length > 262144 || !waiting) {
      lost()
      return
    }
    if (!input.includes('\n')) return
    const current = waiting
    try {
      const result = JSON.parse(input.trim())
      input = ''
      if (typeof result?.ok !== 'boolean') throw Error()
      clearTimeout(current.timer)
      waiting = undefined
      if (result.ok) current.resolve(result.value)
      else current.reject(new NativeError(String(result.code), String(result.note).slice(0, 240)))
    } catch {
      lost()
    }
  })
  return {
    close,
    request(command) {
      return new Promise<NativeReply>((resolve, reject) => {
        if (stopped) return reject(new NativeError('gone', '窗口会话已结束。'))
        if (waiting) return reject(new NativeError('busy', '请等待上次窗口请求完成。'))
        const timer = setTimeout(
          () => {
            waiting = undefined
            reject(
              new NativeError(
                'timeout',
                command.op === 'apply' || command.op === 'applyForm'
                  ? '窗口未及时返回结果。请先核对是否已执行，切勿重复提交。'
                  : '等待应用响应超时，请重新选择窗口。',
              ),
            )
            close()
          },
          command.op === 'windows' ? 6000 : 12000,
        )
        waiting = { resolve, reject, timer }
        child.stdin.write(JSON.stringify(command) + '\n', 'utf8')
      })
    },
  }
}
