import { readData, writeData } from '../core/storage'
import { base64Decode, base64Encode } from '../shared/lan'
import type { ScanPage } from './contract'

const partSize = 1024 * 1024
const key = (scope: string, id: string, part: number) => `${scope}.scan.source.${id}.${part}`
export const partCount = (blob: Blob) => Math.ceil(blob.size / partSize)

// Small independent encrypted records avoid holding a full-size photo in JSON as the user edits.
export async function removeSource(scope: string, page: Pick<ScanPage, 'id' | 'parts'>) {
  for (let i = 0; i < page.parts; i++) await writeData(key(scope, page.id, i), null)
}
export async function storeSource(scope: string, page: ScanPage, blob: Blob, signal: AbortSignal) {
  try {
    for (let i = 0; i < page.parts; i++) {
      signal.throwIfAborted()
      const part = await blob.slice(i * partSize, (i + 1) * partSize).arrayBuffer()
      await writeData(key(scope, page.id, i), base64Encode(new Uint8Array(part)))
    }
    signal.throwIfAborted()
  } catch (error) {
    await removeSource(scope, page).catch(() => {})
    throw error
  }
}
export async function sourceImage(scope: string, page: ScanPage, signal: AbortSignal): Promise<Blob> {
  const parts: BlobPart[] = []
  for (let i = 0; i < page.parts; i++) {
    signal.throwIfAborted()
    const encoded = await readData<string>(key(scope, page.id, i), '')
    if (!encoded) throw new Error('原始扫描图像不完整，请重新导入这一页。')
    parts.push(base64Decode(encoded))
  }
  return new Blob(parts, { type: page.type })
}
