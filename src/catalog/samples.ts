import { readPublic } from '../platform'
import { readData, writeData } from '../core/storage'
import { base64Decode } from '../shared/lan'
import { unpackSignature } from './signed'
import { site } from './release'

const cacheKey = 'samples/public-v1'
const catalogURL = site + 'samples/catalog.json'
export type Example = {
  name: string
  title: string
  description: string
  category: string
  sha256: string
  bytes: number
  data: string
}
export type ExampleSet = { revision: number; items: Example[] }
async function verify(raw: string): Promise<ExampleSet> {
  const set = await unpackSignature(raw)
  if (
    set?.format !== 'lingyuan.samples' ||
    !Number.isSafeInteger(set.revision) ||
    !Array.isArray(set.items) ||
    set.items.length > 60
  )
    throw new Error('练习资料目录格式不兼容。')
  const names = new Set<string>()
  for (const item of set.items as Example[]) {
    if (
      !item ||
      typeof item.name !== 'string' ||
      !/^[a-z][a-z0-9-]{1,80}\.(docx|xlsx|pptx|zip)$/.test(item.name) ||
      names.has(item.name) ||
      ![item.title, item.category, item.description, item.data].every(
        (v) => typeof v === 'string' && !!v,
      ) ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes <= 0 ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    )
      throw new Error('练习资料的格式不受支持。')
    names.add(item.name)
  }
  return set
}
export async function fetchSamples(force: boolean, show: (value: ExampleSet) => void, signal: AbortSignal) {
  const saved = await readData<{ at: number; raw: string } | null>(cacheKey, null).catch(() => null)
  const cached = saved && (await verify(saved.raw).catch(() => null))
  const builtIn = await import('../../site/samples/catalog.json?raw')
    .then((m) => verify(m.default))
    .catch(() => null)
  const past = cached && (!builtIn || cached.revision >= builtIn.revision) ? cached : builtIn
  signal.throwIfAborted()
  if (past) {
    show(past)
    if (!force) return
  }
  const raw = await readPublic(catalogURL, signal)
  const next = await verify(raw)
  signal.throwIfAborted()
  if (past && past.revision > next.revision) throw new Error('站点目录较早，已保留本机资料。')
  show(next)
  await writeData(cacheKey, { at: Date.now(), raw })
}
export async function bytesOf(item: Example) {
  const bytes = base64Decode(item.data)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const signature = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
  if (bytes.length !== item.bytes || signature !== item.sha256)
    throw new Error('这份练习文件未通过校验，请刷新。')
  return bytes
}
