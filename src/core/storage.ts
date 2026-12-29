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
    if (await (await db()).count('data'))
      throw new Error('已有本机加密资料，但没有找到对应密钥。请保留资料目录并切回原系统账号。')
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
type Stored = Disk['data']['value']
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const pending = new Map<string, Promise<void>>()
async function openValue<T>(name: string, item: Stored): Promise<T> {
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: item.iv, additionalData: encoder.encode(name) },
    await getKey(),
    item.data,
  )
  return JSON.parse(decoder.decode(raw)) as T
}
async function sealValue(name: string, value: unknown): Promise<Stored> {
  const key = await getKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(name) },
    key,
    encoder.encode(JSON.stringify(value)),
  )
  return { iv, data }
}
export async function readData<T>(name: string, fallback: T): Promise<T> {
  await pending.get(name)
  const d = await db()
  const item = await d.get('data', name)
  if (!item) return fallback
  return openValue<T>(name, item)
}
async function enqueue(name: string, write: () => Promise<void>) {
  const op = (pending.get(name) ?? Promise.resolve()).then(write, write)
  pending.set(name, op)
  try {
    await op
  } finally {
    if (pending.get(name) === op) pending.delete(name)
  }
}
export async function writeData<T>(name: string, value: T | null) {
  return writeSnapshot(name, () => value)
}

// Compute a queued snapshot only when prior writes have finished. The failure
// callback must run before a later operation can observe a rejected change.
export function writeSnapshot<T>(name: string, read: () => T | null, failed?: () => void) {
  return enqueue(name, async () => {
    try {
      const d = await db()
      const value = read()
      if (value === null) await d.delete('data', name)
      else await d.put('data', await sealValue(name, value), name)
    } catch (e) {
      failed?.()
      throw e
    }
  })
}

// A profile's index and all of its changed parts commit in one IndexedDB transaction.
// Complete async WebCrypto work first, outside the lifetime of the IDB transaction.
export async function commitParts(root: string, index: unknown, changes: Map<string, unknown | null>) {
  return enqueue(root, async () => {
    const d = await db()
    const entries = [...changes.entries()]
    const encoded = new Map<string, Stored | null>()
    for (let i = 0; i < entries.length; i += 32) {
      await Promise.all(
        entries.slice(i, i + 32).map(async ([ref, value]) => {
          const name = root + '/' + ref
          encoded.set(name, value === null ? null : await sealValue(name, value))
        }),
      )
    }
    const head = await sealValue(root, index)
    const tx = d.transaction('data', 'readwrite')
    const writes: Promise<unknown>[] = [tx.done]
    try {
      writes.push(tx.store.put(head, root))
      for (const [name, value] of encoded)
        writes.push(value ? tx.store.put(value, name) : tx.store.delete(name))
      await Promise.all(writes)
    } catch (e) {
      try {
        tx.abort()
      } catch {}
      await Promise.allSettled(writes)
      throw e
    }
  })
}
export async function readParts(root: string, refs: string[]) {
  await pending.get(root)
  const d = await db()
  const parts = new Map<string, object>()
  for (let i = 0; i < refs.length; i += 72) {
    const chunk = refs.slice(i, i + 72)
    const tx = d.transaction('data', 'readonly')
    const [rows] = await Promise.all([
      Promise.all(chunk.map((ref) => tx.store.get(root + '/' + ref))),
      tx.done,
    ])
    await Promise.all(
      rows.map(async (record, j) => {
        if (!record) throw new Error('部分本机记录缺失。请保留原始资料。')
        const ref = chunk[j]
        parts.set(ref, await openValue<object>(root + '/' + ref, record))
      }),
    )
  }
  return parts
}
export async function flushStorage() {
  await Promise.all([...pending.values()])
}

type AdditionalParts = { root: string; heads: object[]; records: Map<string, object> }
/** Restore independent local collections in one transaction. All imported
 * record keys are new. No writes survive if an item or receipt already exists. */
export function addCollections(marker: string, collections: AdditionalParts[], active: () => boolean) {
  const targets = collections.filter((c) => c.heads.length)
  const roots = [marker, ...targets.map((t) => t.root)].sort()
  if (!targets.length || new Set(roots).size !== roots.length) throw Error('请选择要导入的不同资料。')
  const commit = async () => {
    const d = await db()
    const observed = new Map<string, Stored | undefined>()
    const fresh = new Map<string, Stored>()
    const heads = new Map<string, Stored>()
    for (const { root, records, heads: entries } of targets) {
      const row = await d.get('data', root)
      const prior = row ? await openValue<object[]>(root, row) : []
      observed.set(root, row)
      heads.set(root, await sealValue(root, [...entries, ...prior]))
      const values = [...records]
      for (let i = 0; i < values.length; i += 32) {
        if (!active()) throw Error('资料空间已切换，已停止导入。')
        await Promise.all(
          values.slice(i, i + 32).map(async ([key, item]) => {
            const name = root + '/' + key
            fresh.set(name, await sealValue(name, item))
          }),
        )
      }
    }
    const proof = await sealValue(marker, true)
    if (!active()) throw Error('资料空间已切换，已停止导入。')
    const tx = d.transaction('data', 'readwrite')
    const done = tx.done
    const writing: Promise<unknown>[] = [done]
    try {
      const [previous, ...latest] = await Promise.all([
        tx.store.get(marker),
        ...targets.map((c) => tx.store.get(c.root)),
      ])
      if (previous) throw Error('这份备份已经导入过，未重复添加。')
      for (const [i, { root }] of targets.entries()) {
        const a = observed.get(root),
          b = latest[i]
        if (Boolean(a) !== Boolean(b) || (a && b && indexedDB.cmp(a.iv, b.iv) !== 0))
          throw Error('其他窗口刚刚更新了资料，请重试导入。')
      }
      if (!active()) throw Error('资料空间已切换，已停止导入。')
      writing.push(tx.store.add(proof, marker))
      for (const [key, value] of heads) writing.push(tx.store.put(value, key))
      for (const [key, value] of fresh) writing.push(tx.store.add(value, key))
      await Promise.all(writing)
    } catch (error) {
      try {
        tx.abort()
      } catch {}
      await Promise.allSettled(writing)
      throw error
    }
  }
  const lock = (n: number): Promise<void> =>
    n === roots.length ? commit() : enqueue(roots[n], () => lock(n + 1))
  return lock(0)
}
export function deviceScope() {
  return localStorage.getItem('ly.dataScope') || 'guest'
}
