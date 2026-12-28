import type { ProcessInput } from './contract'
import { processPage } from './raster'

self.addEventListener('message', (event: MessageEvent<ProcessInput>) => {
  const result = processPage(event.data)
  self.postMessage(result, { transfer: [result.pixels.buffer] })
})
self.postMessage('ready')
