import { commitParts, readData, readParts, writeData } from '../core/storage'
import { base64Encode, base64Decode } from '../shared/lan'
import { scope } from '../core/app'
import type { Transcript } from './exports/model'
import { transcriptOf } from './exports/validate'

export const recordingBytes = 96 * 1024 * 1024
const block = 512 * 1024
export type MediaRef = { id: string; name: string; mime: string; size: number; when: number }
const part = (file: MediaRef, i: number) => 'recording/' + file.id + '/' + i
const release = (file?: MediaRef) =>
  new Map<string, null>(
    file
      ? Array.from({ length: Math.ceil(file.size / block) }, (_, i) => [part(file, i), null] as const)
      : [],
  )

export type Card = Pick<Transcript, 'id' | 'title' | 'duration' | 'updated'> & {
  count: number
  checked: number
  actions: number
  audio?: MediaRef
  staging?: MediaRef
}
export const book = (owner: string) => 'captions/v1/' + owner
export function summarizeTranscript(record: Transcript): Card {
  const { id, title, duration, updated, cues } = record
  return {
    id,
    title,
    duration,
    updated,
    count: cues.length,
    checked: cues.filter((c) => c.verified).length,
    actions: cues.filter((c) => c.mark === 'action').length,
  }
}
let pending = Promise.resolve()
export async function library(owner: string) {
  await pending
  return readData<Card[]>(book(owner), [])
}
export async function readRecord(owner: string, id: string) {
  await pending
  const files = await readParts(book(owner), [id])
  return transcriptOf(files.get(id), false)
}
export function writeRecord(owner: string, record: Transcript, remove = false) {
  const save = pending.then(async () => {
    const path = book(owner)
    const current = await readData<Card[]>(path, [])
    const previous = current.find((row) => row.id === record.id)
    if (!remove && previous && previous.updated > record.updated)
      throw Error('这份文字稿在其他窗口有更新。请另存副本。')
    const next = current.filter((row) => row.id !== record.id)
    if (!remove) {
      next.unshift({ ...summarizeTranscript(record), audio: previous?.audio })
    }
    const data = remove ? null : transcriptOf(record, false)
    const changes = new Map<string, unknown>(release(previous?.staging))
    if (remove) for (const [name] of release(previous?.audio)) changes.set(name, null)
    changes.set(record.id, data)
    await commitParts(path, next, changes)
    window.dispatchEvent(new CustomEvent('lingyuan:transcript-saved', { detail: owner }))
  })
  pending = save.catch(() => {})
  return save
}

/** Store only an explicit local copy. A staged copy remains unreachable to playback
 * until every chunk has been encrypted and the index update has committed. */
export async function keepMedia(
  owner: string,
  id: string,
  file: File | undefined,
  onProgress: (value: number) => void,
  signal: AbortSignal,
) {
  if (file && (!file.size || file.size > recordingBytes))
    throw Error('本机音频副本限 96 MB，请保留原始文件。')
  const path = book(owner)
  const media = file
    ? {
        id: crypto.randomUUID(),
        size: file.size,
        name: file.name,
        mime: file.type,
        when: file.lastModified,
      }
    : undefined
  const op = pending.then(async () => {
    const cards = await readData<Card[]>(path, [])
    const item = cards.find((c) => c.id === id)
    if (!item || scope() !== owner) throw Error('原文字稿已移除或账号已切换。')
    const next = (audio?: MediaRef, staging?: MediaRef) =>
      cards.map((row) => (row === item ? { ...item, audio, staging } : row))
    signal.throwIfAborted()
    if (file && media) {
      await commitParts(path, next(item.audio, media), release(item.staging))
      try {
        for (let start = 0; start < file.size; start += block) {
          signal.throwIfAborted()
          if (scope() !== owner) throw Error('保存期间已切换账号。')
          const data = new Uint8Array(await file.slice(start, start + block).arrayBuffer())
          await writeData(path + '/' + part(media, start / block), base64Encode(data))
          onProgress(Math.round((100 * Math.min(file.size, start + block)) / file.size))
        }
        signal.throwIfAborted()
        if (scope() !== owner) throw Error('保存期间已切换账号。')
        await commitParts(path, next(media), release(item.audio))
      } catch (error) {
        await commitParts(path, next(item.audio), release(media))
        throw error
      }
    } else {
      await commitParts(path, next(), new Map([...release(item.staging), ...release(item.audio)]))
    }
    window.dispatchEvent(new CustomEvent('lingyuan:transcript-saved', { detail: owner }))
  })
  pending = op.catch(() => {})
  await op
  return media
}

export async function reopenMedia(owner: string, file: MediaRef) {
  await pending
  const path = book(owner)
  const parts: Uint8Array<ArrayBuffer>[] = []
  for (let start = 0; start < file.size; start += block) {
    if (scope() !== owner) throw Error('当前账号已变化。')
    const saved = await readData<string>(path + '/' + part(file, start / block), '')
    const bytes = base64Decode(saved)
    if (bytes.length !== Math.min(block, file.size - start)) throw Error('音频副本不完整，请重新关联原件。')
    parts.push(bytes)
  }
  return new File(parts, file.name, { type: file.mime, lastModified: file.when })
}
