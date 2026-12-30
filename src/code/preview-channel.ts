import agent from './preview-agent.js?raw'
import scan from './preview-scan.js?raw'
import { mountFrame, type Page } from './preview'
import {
  logText,
  readObservation,
  styleKeys,
  type PreviewControl,
  type ObservationEvent,
} from './preview-protocol'

export type Connection = 'connecting' | 'ready' | 'unavailable'

/** The CSP-pinned frame already runs local scripts as blobs. Stage our fixed
 * observer first, on a transient copy, without enabling another script origin.
 * No project text, paths or host state are interpolated in the observer. */
export function debugPage(
  frame: HTMLIFrameElement,
  page: Page,
  insertion: number,
  status: (state: Connection) => void,
  receive: (event: ObservationEvent) => void,
) {
  const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  const key = 'lingyuan-preview-' + token + '.js'
  const files = new Map(page.files)
  files.set(
    key,
    '(' + agent + '\n)(' + JSON.stringify(token) + ',' + JSON.stringify(styleKeys) + ',(' + scan + '\n))',
  )
  const html =
    page.html.slice(0, insertion) + '<script src="' + key + '"></script>' + page.html.slice(insertion)
  let port: MessagePort | undefined
  let stopped = false
  function connect(event: MessageEvent<unknown>) {
    const data = event.data
    if (
      stopped ||
      port ||
      event.source !== frame.contentWindow ||
      event.origin !== 'null' ||
      event.ports.length !== 1 ||
      !data ||
      typeof data !== 'object' ||
      !('kind' in data) ||
      data.kind !== 'lingyuan:preview-ready' ||
      !('token' in data) ||
      data.token !== token
    )
      return
    window.removeEventListener('message', connect)
    clearTimeout(timeout)
    port = event.ports[0]
    port.onmessage = ({ data }) => {
      if (stopped) return
      const event = readObservation(data)
      if (event) receive(event)
    }
    status('ready')
  }
  window.addEventListener('message', connect)
  const timeout = setTimeout(() => {
    if (!stopped && !port) status('unavailable')
  }, 5000)
  const dispose = mountFrame(
    frame,
    { mode: 'page', html, files },
    (raw, error) => {
      if (!error || stopped) return
      const text = logText(raw)
      if (text) receive({ kind: 'runtime', error: { text, script: -1, line: 0, column: 0 } })
    },
    () => {},
  )
  return {
    control(message: PreviewControl) {
      if (!stopped) port?.postMessage(message)
    },
    dispose() {
      stopped = true
      clearTimeout(timeout)
      window.removeEventListener('message', connect)
      port?.close()
      dispose()
    },
  }
}
