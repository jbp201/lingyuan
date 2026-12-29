import type { CommandResult, SourceFile } from './contracts'
import { FRAME_HASH, FRAME_SCRIPT } from './frame'
import { relativeName } from './files'

export type Page = { mode: 'page'; html: string; files: Map<string, string> }
type Script = { mode: 'run'; source: string }
type Output = (text: string, error: boolean) => void

export function dependency(page: string, raw: string): string | null {
  if (!raw || /^[a-z]+:|^[\\/]/i.test(raw)) return null
  try {
    const url = new URL(raw, 'https://project.invalid/' + page)
    if (url.origin !== 'https://project.invalid') return null
    return relativeName(decodeURIComponent(url.pathname.slice(1)))
  } catch {
    return null
  }
}

export async function preparePage(
  file: SourceFile,
  load: (path: string) => Promise<string>,
): Promise<Page> {
  const template = document.createElement('template')
  template.innerHTML = file.text
  const files = new Map<string, string>()
  let size = file.text.length
  const dependencies = template.content.querySelectorAll('script[src],link[rel="stylesheet"][href]')
  for (const node of dependencies) {
    const src = node.getAttribute('src') || node.getAttribute('href') || ''
    const path = dependency(file.path, src)
    if (!path || !/\.(?:[cm]?js|css)$/i.test(path) || files.has(src)) continue
    const source = await load(path)
    size += source.length
    if (files.size >= 24 || size > 4_000_000) throw new Error('此页面依赖过多，请精简后预览。')
    files.set(src, source)
  }
  return { mode: 'page', html: file.text, files }
}

const policy = [
  "default-src 'none'",
  `script-src '${FRAME_HASH}' blob:`,
  "style-src 'unsafe-inline'",
  "connect-src 'none'",
  'worker-src blob:',
  "frame-src 'none'",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

export function mountFrame(
  frame: HTMLIFrameElement,
  payload: Page | Script,
  output: Output,
  finish: () => void,
): () => void {
  const channel = new MessageChannel()
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  const watchdog = setTimeout(() => {
    output('沙盒无法启动，请检查应用的安全策略。', true)
    finish()
  }, 4500)
  channel.port1.onmessage = ({ data }) => {
    if (data?.kind === 'ready') {
      clearTimeout(watchdog)
      channel.port1.postMessage(payload)
    } else if (data?.kind === 'end') finish()
    else if (typeof data?.text === 'string') output(data.text.slice(0, 64_000), data.kind === 'error')
  }
  frame.onload = () => {
    frame.onload = null
    frame.contentWindow?.postMessage('lingyuan:project', '*', [channel.port2])
  }
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script>${FRAME_SCRIPT}</script></body></html>`
  return () => {
    clearTimeout(watchdog)
    frame.onload = null
    channel.port1.close()
    channel.port2.close()
    frame.removeAttribute('srcdoc')
  }
}

export async function runJavaScript(
  source: string,
  requestId: string,
  signal: AbortSignal,
  write: Output,
): Promise<CommandResult> {
  signal.throwIfAborted()
  const started = Date.now()
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.title = 'JavaScript 隔离运行'
    let output = ''
    let failed = false
    const print: Output = (text, error) => {
      failed ||= error
      output += text + '\n'
      write(text + '\n', error)
    }
    const cancel = () => done('cancelled')
    const timeout = setTimeout(() => done('timeout'), 12_000)
    function done(status: CommandResult['status']) {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      dispose()
      frame.remove()
      resolve({
        requestId,
        status,
        output,
        durationMs: Date.now() - started,
        exitCode: status === 'finished' ? 0 : status === 'failed' ? 1 : null,
        truncated: output.length >= 64000,
      })
    }
    const dispose = mountFrame(frame, { mode: 'run', source }, print, () =>
      done(failed ? 'failed' : 'finished'),
    )
    signal.addEventListener('abort', cancel, { once: true })
    document.body.append(frame)
  })
}
