import { scope } from '../core/app'
import { addCollections, readData } from '../core/storage'
import {
  book,
  library,
  readRecord,
  summarizeTranscript,
  type Card as TranscriptCard,
} from '../listen/library'
import type { Transcript } from '../listen/exports/model'
import { transcriptOf } from '../listen/exports/validate'
import { dateValid } from '../planner/dates'
import { books, loadBook, shelf } from '../study/library'
import { cardFace, cleanDraft, describe, grades, limits } from '../study/core'
import type { ActiveRound, Card, Deck, Grade, Index, Score, PracticeConfig } from '../study/types'
import { redactShare } from '../sync/wire'

export type Catalog = { decks: Index[]; records: TranscriptCard[] }
export type Restored = {
  uid: string
  created: number
  decks: Deck[]
  records: Transcript[]
  linked: number
}
const format = 'lingyuan.school'
export const isSchool = (raw: unknown) =>
  !!raw && typeof raw === 'object' && 'format' in raw && raw.format === format
export const ledger = (owner: string, uid: string) => 'vault/school/1/' + owner + '/' + uid
export async function list(owner: string): Promise<Catalog> {
  const [decks, records] = await Promise.all([books(owner), library(owner)])
  return { decks, records }
}
export type Preferences = { keepNames: boolean; keepNotes: boolean; keepEvidence: boolean }
function clipmap(items: Transcript[]) {
  const parts = new Map<string, { index: number; order: Map<string, number> }>()
  for (const [index, t] of items.entries()) {
    parts.set('transcript/' + t.id, { index, order: new Map(t.cues.map((c, n) => [c.id, n])) })
  }
  return parts
}
// Portable references are positions within this package only. A receiving
// device never resolves pointers against pre-existing local notes or projects.
export function encode(decks: Deck[], records: Transcript[], options: Preferences) {
  const links = clipmap(records)
  return {
    format,
    v: 1,
    uid: crypto.randomUUID(),
    created: Date.now(),
    records: records.map((t) => ({
      title: t.title,
      created: t.created,
      updated: t.updated,
      duration: t.duration,
      cues: t.cues.map((c) => ({
        text: c.text,
        start: c.start,
        end: c.end,
        verified: c.verified,
        pinned: c.pinned,
        mark: c.mark,
        score: c.score,
        note: options.keepNotes ? c.note : undefined,
        speaker: options.keepNames ? c.speaker : undefined,
        owner: options.keepNames ? c.owner : undefined,
        due: c.due,
      })),
    })),
    decks: decks.map((d) => {
      const slots = new Map(d.cards.map((c, i) => [c.id, i]))
      const resume = d.resume && {
        config: d.resume.config,
        order: d.resume.ids.map((id) => slots.get(id)),
        answers: (d.resume.answers || []).map((a) => a.grade || 'skip'),
      }
      return {
        title: d.title,
        created: d.created,
        updated: d.updated,
        log: d.log,
        resume,
        cards: d.cards.map((c) => {
          const source = c.origin && options.keepEvidence ? links.get(c.origin.key) : undefined
          const cue = source?.order.get(c.origin?.cue || '')
          const face = cardFace(c)
          if (!options.keepEvidence) {
            face.quote = undefined
            face.source = undefined
          }
          return {
            ...face,
            pinned: c.pinned,
            paused: c.paused,
            score: c.score,
            link: source && cue !== undefined ? [source.index, cue] : undefined,
          }
        }),
      }
    }),
  }
}
const textBytes = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).length
export async function collect(
  owner: string,
  selected: Catalog,
  options: Preferences,
  progress: (count: number) => void,
) {
  const records: Transcript[] = [],
    decks: Deck[] = []
  let bytes = 0,
    count = 0
  const check = (value: unknown) => {
    if (scope() !== owner) throw Error('资料空间已切换。')
    bytes += textBytes(value)
    if (bytes > 49 * 1024 * 1024) throw Error('选择的内容较多，请减少数量后分批备份。')
    progress(++count)
  }
  for (const ref of selected.records) {
    const t = await readRecord(owner, ref.id)
    if (t.updated !== ref.updated) throw Error('所选文字稿刚刚有修改，请刷新清单后再试。')
    records.push(t)
    check(t)
  }
  for (const ref of selected.decks) {
    const d = await loadBook(owner, ref.id)
    if (d.updated !== ref.updated) throw Error('所选卡组刚刚有修改，请刷新清单后再试。')
    decks.push(d)
    check(d)
  }
  const raw = encode(decks, records, options)
  // As for regular backups, filter common token forms even from manually entered text.
  const filtered = JSON.parse(
    JSON.stringify(raw, (_key, value) => (typeof value === 'string' ? redactShare(value) : value)),
  ) as unknown
  decode(filtered)
  return filtered
}

type Plain = Record<string, unknown>
const invalid = (): never => {
  throw Error('学习资料不完整或格式有误，请从原设备重新备份。')
}
const obj = (value: unknown): Plain =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Plain) : invalid()
const listOf = (value: unknown, max: number): unknown[] =>
  Array.isArray(value) && value.length <= max ? value : invalid()
const int = (v: unknown, high = 100000000, low = 0) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= low && v <= high ? v : invalid()
const time = (v: unknown) => int(v, 8640000000000000)
const flag = (v: unknown) => (v === undefined ? undefined : typeof v === 'boolean' ? v : invalid())
const word = (v: unknown, n: number) =>
  typeof v === 'string' && v.length <= n && !v.includes('\0') ? redactShare(v) : invalid()
const optional = (v: unknown, n: number) => (v === undefined ? undefined : word(v, n))
const rating = (v: unknown): Grade => grades.find((k) => v === k) || invalid()
const score = (data: unknown): Score => {
  const x = obj(data)
  const attempts = int(x.attempts)
  const reviewed = x.reviewed === undefined ? undefined : time(x.reviewed)
  const due = x.due === undefined ? undefined : time(x.due)
  const last = x.last === undefined ? undefined : rating(x.last)
  if (attempts && (!last || reviewed === undefined || due === undefined)) invalid()
  return {
    attempts,
    last,
    reviewed,
    due,
    dayStart: x.dayStart === undefined ? undefined : int(x.dayStart, 365),
    interval: int(x.interval, 365),
    misses: int(x.misses, attempts),
    streak: int(x.streak, attempts),
  }
}
function resume(input: unknown, cards: Card[]): ActiveRound | undefined {
  if (input === undefined) return
  const x = obj(input),
    c = obj(x.config)
  const ids = listOf(x.order, 150).map((n) => {
    const card = cards[int(n, cards.length - 1)]
    return card && !card.paused ? card.id : invalid()
  })
  if (!ids.length || new Set(ids).size !== ids.length) invalid()
  const answers = listOf(x.answers, ids.length - 1).map((v, i) => ({
    id: ids[i],
    grade: v === 'skip' ? undefined : rating(v),
  }))
  const drill = (['due', 'mistakes', 'browse', 'stars'] as const).find((v) => c.drill === v) || invalid()
  const method = (['recall', 'type', 'choose'] as const).find((v) => v === c.method) || invalid()
  const config: PracticeConfig = {
    drill,
    method,
    max: int(c.max, 150, 1),
    tag: word(c.tag, 32),
    reverse: !!flag(c.reverse),
    shuffle: !!flag(c.shuffle),
  }
  return { ids, config, answers }
}
export function decode(input: unknown): Restored {
  const x = obj(input)
  if (x.format !== format || x.v !== 1) return invalid()
  const uid = word(x.uid, 36)
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(uid)) invalid()
  const records = listOf(x.records, 500).map((raw) => {
    const v = obj(raw)
    // Deliberately ignore media names, IDs and any unrecognised private data.
    const record = transcriptOf({ ...v, mediaName: undefined }, true)
    record.title = redactShare(record.title)
    for (const c of record.cues) {
      for (const f of ['text', 'note', 'owner', 'speaker', 'due'] as const)
        if (c[f]) c[f] = redactShare(c[f]!)
    }
    return record
  })
  let linked = 0
  const decks = listOf(x.decks, 500).map((raw): Deck => {
    const v = obj(raw)
    const title = word(v.title, limits.title).trim()
    if (!title || /[\r\n]/.test(title)) invalid()
    const cards = listOf(v.cards, limits.cards).map((item): Card => {
      const c = obj(item)
      const face = cleanDraft({
        front: word(c.front, limits.front),
        back: word(c.back, limits.back),
        hint: optional(c.hint, limits.hint),
        quote: optional(c.quote, limits.quote),
        source: optional(c.source, limits.source),
        tags: listOf(c.tags, 10).map((t) => word(t, 32)),
      })
      if (c.link !== undefined) {
        const [r, i] = listOf(c.link, 2)
        const record = records[int(r, records.length - 1)]
        const cue = record.cues[int(i, record.cues.length - 1)]
        if (!cue) invalid()
        face.origin = { key: 'transcript/' + record.id, cue: cue.id }
        linked++
      }
      return {
        ...face,
        id: crypto.randomUUID(),
        paused: flag(c.paused),
        pinned: flag(c.pinned),
        score: score(c.score),
      }
    })
    const log = listOf(v.log, 366).map((entry) => {
      const day = obj(entry),
        date = word(day.day, 10)
      if (!dateValid(date)) invalid()
      return {
        day: date,
        again: int(day.again),
        hard: int(day.hard),
        good: int(day.good),
        easy: int(day.easy),
      }
    })
    if (new Set(log.map((v) => v.day)).size !== log.length) invalid()
    return {
      id: crypto.randomUUID(),
      title,
      cards,
      log,
      resume: resume(v.resume, cards),
      created: time(v.created),
      updated: time(v.updated),
    }
  })
  if (!decks.length && !records.length) invalid()
  return { uid, created: time(x.created), decks, records, linked }
}

export async function insert(owner: string, pack: Restored) {
  const key = ledger(owner, pack.uid)
  if (await readData(key, false)) throw Error('相同文件已导入，未重复添加。')
  const { decks, records } = pack
  await Promise.all([books(owner), library(owner)])
  await addCollections(
    key,
    [
      {
        root: book(owner),
        heads: records.map(summarizeTranscript),
        records: new Map(records.map((t) => [t.id, t])),
      },
      {
        root: shelf(owner),
        heads: decks.map(describe),
        records: new Map(decks.flatMap((d) => d.cards.map((c) => [c.id, c] as const))),
      },
    ],
    () => owner === scope(),
  )
  if (owner === scope())
    for (const name of ['lingyuan:transcript-saved', 'lingyuan:study-changed'])
      window.dispatchEvent(new CustomEvent(name, { detail: owner }))
}
