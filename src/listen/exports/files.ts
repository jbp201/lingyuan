import { workCopy } from './import'
import { transcriptLimits } from './model'
import { products, type Plan } from './plan'
import { subtitle } from './subtitle'
import { plainText } from './text'

export async function render(plan: Plan, signal: AbortSignal, step: (value: string) => void) {
  signal.throwIfAborted()
  const { product } = plan
  const encode = (text: string) => new TextEncoder().encode(text)
  let bytes: Uint8Array
  if (plan.kind === 'copy') bytes = encode(workCopy(plan.record))
  else if (product === 'srt' || product === 'vtt')
    bytes = encode((product === 'srt' ? '\uFEFF' : '') + subtitle(plan))
  else if (product === 'txt') bytes = encode('\uFEFF' + plainText(plan))
  else if (product === 'actions' || product === 'review') {
    bytes = await (await import('./excel')).actionWorkbook(plan, signal, step)
  } else bytes = await (await import('./word')).transcriptWord(plan, signal, step)
  signal.throwIfAborted()
  if (
    (product === 'copy' || product === 'srt' || product === 'vtt') &&
    bytes.length > transcriptLimits.bytes
  )
    throw new Error('输出超过 24 MB，请缩小范围后分批交付。')
  return { bytes, name: plan.filename, mime: products[product].mime }
}
