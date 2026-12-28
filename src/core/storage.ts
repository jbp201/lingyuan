import { openDB, type DBSchema } from 'idb'
import { base64Encode, base64Decode } from '../shared/lan'
import { platform } from '../platform'
interface Disk extends DBSchema {
  data: { key: string; value: { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } }
}
const browser = platform.kind === 'browser'
let database: ReturnType<typeof openDB<Disk>> | undefined
const db = () =>
  (database ??= openDB<Disk>('lingyuan-workbench', 1, {
    upgrade(d) {
      d.createObjectStore('data')
    },
  }))
let master: Promise<CryptoKey> | null = null
async function loadKey() {
  const key = 'ly.workbench.master.v1'
  const encoded = browser ? localStorage.getItem(key) : await platform.readSecret(key)
  let raw = encoded ? base64Decode(encoded) : null
  if (!raw) {
    raw = crypto.getRandomValues(new Uint8Array(32))
    if (browser) localStorage.setItem(key, base64Encode(raw))
    else await platform.writeSecret(key, base64Encode(raw))
  }
  return crypto.subtle.importKey('raw', Uint8Array.from(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])
}
function getKey() {
  return (master ??= loadKey().catch((err) => {
    master = null
    throw err
  }))
}
const encoder = new TextEncoder()
const pending = new Map<string, Promise<void>>()
export async function readData<T>(name: string, fallback: T): Promise<T> {
  await pending.get(name)
  const d = await db()
  const item = await d.get('data', name)
  if (!item) return fallback
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: item.iv, additionalData: encoder.encode(name) },
    await getKey(),
    item.data,
  )
  return JSON.parse(new TextDecoder().decode(raw)) as T
}
export async function writeData<T>(name: string, value: T | null) {
  const write = async () => {
    const d = await db()
    if (value === null) {
      await d.delete('data', name)
      return
    }
    const key = await getKey()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(name) },
      key,
      encoder.encode(JSON.stringify(value)),
    )
    await d.put('data', { iv, data }, name)
  }
  const op = (pending.get(name) ?? Promise.resolve()).then(write, write)
  pending.set(name, op)
  try {
    await op
  } finally {
    if (pending.get(name) === op) pending.delete(name)
  }
}
export async function flushStorage() {
  await Promise.all([...pending.values()])
}
export function deviceScope() {
  return localStorage.getItem('ly.dataScope') || 'guest'
}
