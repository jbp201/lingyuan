import nacl from 'tweetnacl'
import { CloudError, type CloudMessage } from './cloud-contracts'

export const MAX_MESSAGE_BYTES = 512 * 1024
export const MAX_CIPHER_LENGTH = 1_048_576

export interface Identity {
  userId: number
  id: string
  publicKey: string
  secretKey: Uint8Array
  deviceSecret: string
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}
export function validLink(value: unknown): value is string {
  return typeof value === 'string' && /^[\w.-]{1,160}$/.test(value)
}
const encoder = new TextEncoder()

function encode(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let pos = 0; pos < bytes.length; pos += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(pos, pos + 8192)))
  return btoa(parts.join(''))
}
function decode(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function publicBytes(value: string): Uint8Array {
  if (typeof value === 'string' && /^[\w+/]{43}=$/.test(value)) {
    const bytes = decode(value)
    if (bytes.length === nacl.box.publicKeyLength && encode(bytes) === value && bytes.some(Boolean))
      return bytes
  }
  throw new CloudError('identity', '设备公钥无效。')
}

export function newIdentity(userId: number): Identity {
  const pair = nacl.box.keyPair()
  const deviceSecret = encode(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  return {
    userId,
    id: crypto.randomUUID(),
    publicKey: encode(pair.publicKey),
    secretKey: pair.secretKey,
    deviceSecret,
  }
}
export function serializeIdentity(identity: Identity): string {
  return JSON.stringify({ ...identity, secretKey: encode(identity.secretKey) })
}
export function restoreIdentity(raw: string, userId: number): Identity {
  try {
    const saved = JSON.parse(raw)
    const secretKey = decode(saved.secretKey)
    const derived = nacl.box.keyPair.fromSecretKey(secretKey)
    if (
      saved.userId === userId &&
      validId(saved.id) &&
      typeof saved.deviceSecret === 'string' &&
      /^[\w-]{43}$/.test(saved.deviceSecret) &&
      encode(derived.publicKey) === saved.publicKey
    ) {
      return {
        userId,
        id: saved.id,
        publicKey: saved.publicKey,
        secretKey,
        deviceSecret: saved.deviceSecret,
      }
    }
  } catch {
    /* Invalid stored identities must never be silently replaced. */
  }
  throw new CloudError('identity', '此账号的设备身份无法读取，请检查安全存储。')
}

/** Public comparison value, never used as a key. Fixed-length canonical byte strings. */
export async function verificationFingerprint(first: string, second: string): Promise<string> {
  const a = publicBytes(first)
  const b = publicBytes(second)
  const diff = a.findIndex((v, i) => v !== b[i])
  if (diff < 0) throw new CloudError('identity', '两台设备使用了相同公钥。')
  const bytes = new Uint8Array(64)
  const aFirst = a[diff] < b[diff]
  bytes.set(aFirst ? a : b)
  bytes.set(aFirst ? b : a, 32)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}
export function shortCode(fingerprint: string): string {
  return fingerprint.slice(0, 16).match(/.{4}/g)?.join(' ') ?? ''
}

interface Destination {
  id: string
  publicKey: string
  linkId: string
}

export function seal(sender: Identity, peer: Destination, id: string, text: string): string {
  if (!text || text.length > MAX_MESSAGE_BYTES || encoder.encode(text).length > MAX_MESSAGE_BYTES) {
    throw new CloudError('size', '单条同步消息需为 1 到 524288 字节。')
  }
  const fields = { v: 1, userId: sender.userId, id, from: sender.id, to: peer.id, linkId: peer.linkId }
  const body = encoder.encode(JSON.stringify(fields) + '\n' + text)
  const nonce = crypto.getRandomValues(new Uint8Array(nacl.box.nonceLength))
  const encrypted = nacl.box(body, nonce, publicBytes(peer.publicKey), sender.secretKey)
  const wire = new Uint8Array(nonce.length + encrypted.length)
  wire.set(nonce)
  wire.set(encrypted, nonce.length)
  const cipher = encode(wire)
  if (cipher.length > MAX_CIPHER_LENGTH) throw new CloudError('size', '加密消息超过设备通道的大小限制。')
  return cipher
}

export function unseal(receiver: Identity, peer: Destination, message: CloudMessage): string | null {
  if (
    message.cipher.length > MAX_CIPHER_LENGTH ||
    message.from !== peer.id ||
    message.linkId !== peer.linkId
  )
    return null
  try {
    const bytes = decode(message.cipher)
    const n = nacl.box.nonceLength
    if (bytes.length < n + nacl.box.overheadLength + 1) return null
    const clear = nacl.box.open(
      bytes.subarray(n),
      bytes.subarray(0, n),
      publicBytes(peer.publicKey),
      receiver.secretKey,
    )
    if (!clear) return null
    const split = clear.indexOf(10)
    if (split < 0 || split > 1024 || clear.length - split - 1 > MAX_MESSAGE_BYTES) return null
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const fields = JSON.parse(decoder.decode(clear.subarray(0, split)))
    if (
      fields.v !== 1 ||
      fields.userId !== receiver.userId ||
      fields.id !== message.id ||
      fields.to !== receiver.id ||
      fields.from !== peer.id ||
      fields.linkId !== peer.linkId
    )
      return null
    return decoder.decode(clear.subarray(split + 1)) || null
  } catch {
    return null
  }
}
