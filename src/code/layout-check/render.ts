import startup from './inert.js?raw'
import scan from '../preview-scan.js?raw'
import { mountFrame, type Page } from '../preview'
import { readObservation, type Findings } from '../preview-protocol'
import {
  properties,
  type LayoutInput,
  type Projection,
  type View,
  type Hint,
  type StyleRequest,
} from './contract'

const unavailable = (stage: string) =>
  Error('本机静态布局检查' + stage + '。请缩小范围，或重新打开项目再试。')
function parse<T>(text: string | StyleRequest, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('./markup.worker.ts', import.meta.url), {
      type: 'module',
      name: 'Lingyuan static layout',
    })
    const finish = () => {
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    const cancel = () => {
      finish()
      reject(signal.reason)
    }
    worker.onerror = worker.onmessageerror = () => {
      finish()
      reject(unavailable('未能启动 HTML 解析器'))
    }
    worker.onmessage = (event) => {
      finish()
      if (!event.data?.ok) reject(Error('HTML 结构过多或无法解析，请选择更小的页面。'))
      else resolve(event.data.value)
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      worker.postMessage(text)
    } catch {
      finish()
      reject(unavailable('无法将已保存页面交给本机解析器'))
    }
  })
}

export const markup = (text: string, signal: AbortSignal) => parse<Projection>(text, signal)
export const spans = (input: StyleRequest, signal: AbortSignal) => parse<(number | null)[]>(input, signal)
export type Measurement = { report: Findings; partial: boolean; hints: Hint[] }

function readHints(raw: unknown): Hint[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 16)
    .filter(
      (v) =>
        v &&
        Number.isSafeInteger(v.node) &&
        v.node > 0 &&
        v.node <= 80 &&
        Number.isSafeInteger(v.owner) &&
        v.owner >= -1 &&
        v.owner < 96 &&
        typeof v.selector === 'string' &&
        /^[\p{L}\p{N}_*.:,>~+# -]{1,180}$/u.test(v.selector) &&
        properties.includes(v.property),
    )
}

// No user markup, resource path, CSS or label is ever interpolated into
// executable code. The pre-existing bootstrap runs only this app-owned
// script. Project data crosses a private port after the inner CSP locks.
export function measure(input: LayoutInput, size: View, signal: AbortSignal) {
  signal.throwIfAborted()
  const token = crypto.randomUUID()
  const key = 'lingyuan-static.js'
  const page: Page = {
    mode: 'page',
    html: '<script src="' + key + '"></script>',
    files: new Map([[key, '(' + startup + '\n)(' + JSON.stringify(token) + ',(' + scan + '\n))']]),
  }
  return new Promise<Measurement>((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.title = '本机静态布局检查'
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.inert = true
    Object.assign(frame.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      border: '0',
      padding: '0',
      margin: '0',
      maxWidth: 'none',
      maxHeight: 'none',
      pointerEvents: 'none',
      opacity: '0',
      zIndex: '-1',
      width: size.width + 'px',
      height: size.height + 'px',
    })
    let port: MessagePort | undefined
    let dispose: (() => void) | undefined
    let ended = false
    const close = () => {
      ended = true
      signal.removeEventListener('abort', cancel)
      window.removeEventListener('message', connect)
      port?.close()
      dispose?.()
      frame.remove()
    }
    const cancel = () => {
      close()
      reject(signal.reason)
    }
    const failed = (stage: string) => {
      close()
      reject(unavailable(stage))
    }
    function connect(event: MessageEvent) {
      if (
        ended ||
        port ||
        event.source !== frame.contentWindow ||
        event.origin !== 'null' ||
        event.ports.length !== 1 ||
        event.data?.kind !== 'lingyuan:layout-ready' ||
        event.data.token !== token
      )
        return
      window.removeEventListener('message', connect)
      port = event.ports[0]
      // Chromium can finish loading an offscreen frame before the embedder's
      // first layout. Commit its dimensions before publishing the projection.
      const box = frame.getBoundingClientRect()
      if (Math.abs(box.width - size.width) > 1 || Math.abs(box.height - size.height) > 1)
        return failed('没有获得预定的显示区域')
      port.onmessageerror = () => failed('无法读取测量结果')
      port.onmessage = ({ data }) => {
        if (ended) return
        if (data?.kind === 'viewport')
          return failed('未等到 ' + size.width + ' × ' + size.height + ' 视口就绪')
        const message = readObservation(data)
        if (message?.kind !== 'findings')
          return failed(data?.kind === 'failed' ? '未能生成静态视图' : '收到的测量数据不完整')
        const { report } = message
        if (report.width !== size.width || report.height !== size.height || !report.layout)
          return failed(
            '视口不符，预期 ' +
              size.width +
              ' × ' +
              size.height +
              '，测得 ' +
              report.width +
              ' × ' +
              report.height +
              '，可用宽度 ' +
              report.layout,
          )
        close()
        resolve({ report, partial: data.partial === true, hints: readHints(data.hints) })
      }
      try {
        port.postMessage({ page: input, width: size.width, height: size.height })
      } catch {
        failed('未能向本机视图提交页面结构')
      }
    }
    window.addEventListener('message', connect)
    signal.addEventListener('abort', cancel, { once: true })
    try {
      dispose = mountFrame(
        frame,
        page,
        (_message, error) => {
          if (error) failed('未能启动隔离视图')
        },
        () => {},
      )
      document.body.append(frame)
    } catch {
      failed('未能创建隔离视图')
    }
  })
}
