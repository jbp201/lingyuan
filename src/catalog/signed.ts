import { base64Decode } from '../shared/lan'
import signers from './signers.json'
export async function unpackSignature(raw: string) {
  if (!raw || raw.length > 800000) throw new Error('下载清单不完整，稍后可以重新检查。')
  const item = JSON.parse(raw)
  if (item.signer !== 'v1' || typeof item.signature !== 'string' || typeof item.payload !== 'string')
    throw new Error('清单格式与此版本不兼容。')
  const pub = await crypto.subtle.importKey(
    'spki',
    base64Decode(signers.v1),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  )
  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pub,
    base64Decode(item.signature),
    new TextEncoder().encode(item.payload),
  )
  if (!ok) throw new Error('无法确认发布来源，已保留本机版本。')
  return JSON.parse(item.payload)
}
