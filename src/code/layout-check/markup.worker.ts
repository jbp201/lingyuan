import { projectHTML } from './markup'
import { styleSpans } from './style-spans'
import type { StyleRequest } from './contract'

// No DOM, network or filesystem adapters. Project scripts are skipped by
// the projection and can never become part of an executable frame payload.
self.onmessage = ({ data }: MessageEvent<string | StyleRequest>) => {
  try {
    self.postMessage({ ok: true, value: typeof data === 'string' ? projectHTML(data) : styleSpans(data) })
  } catch {
    self.postMessage({ ok: false })
  }
}
