import { projectHTML } from './markup'

// No DOM, network or filesystem adapters. Project scripts are skipped by
// the projection and can never become part of an executable frame payload.
self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    self.postMessage({ ok: true, page: projectHTML(data) })
  } catch {
    self.postMessage({ ok: false })
  }
}
