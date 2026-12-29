import { addDays, dateKey, dateAt } from '../planner/dates'
import type { Card, CardDraft, CardFace, Day, Deck, Grade, Index, PracticeConfig, Score } from './types'

export const limits = {
  front: 700,
  back: 3500,
  hint: 700,
  quote: 1600,
  source: 220,
  title: 80,
  cards: 3000,
}
export const grades: Grade[] = ['again', 'hard', 'good', 'easy']
export const gradeNames: Record<Grade, string> = {
  again: '没记住',
  hard: '有点难',
  good: '记得',
  easy: '很熟练',
}
export const readable = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
export const signature = (card: Pick<CardFace, 'front' | 'back'>) =>
  JSON.stringify([readable(card.front), readable(card.back)])
export const uniqueTags = (tags: string[]) => [...new Set(tags.map((s) => s.trim()).filter(Boolean))]
export const shortText = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/u, '')
export function cleanDraft(row: CardDraft): CardDraft {
  const { origin } = row
  const clean = (s: string | undefined, n: number, label: string) => {
    const v = s?.trim() || ''
    if (v.length > n || v.includes('\0')) throw Error(label + '最多 ' + n + ' 字符，不能含空字符。')
    if (/[\u0001-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/u.test(v))
      throw Error(label + '含有无效字符，请检查粘贴内容。')
    return v
  }
  const front = clean(row.front, limits.front, '正面')
  const back = clean(row.back, limits.back, '背面')
  if (!front || !back) throw Error('请填好问题和答案。')
  const tags = uniqueTags(row.tags)
  if (tags.length > 10 || tags.some((t) => t.length > 32 || /[\u0000-\u001f\ufffe\uffff\p{Cs}]/u.test(t)))
    throw Error('每张卡片最多 10 个标签，每个标签最多 32 字符。')
  return {
    front,
    back,
    hint: clean(row.hint, limits.hint, '提示') || undefined,
    source: clean(row.source, limits.source, '来源名称') || undefined,
    quote: clean(row.quote, limits.quote, '原句') || undefined,
    tags,
    origin,
  }
}
export const emptyScore = (): Score => ({ attempts: 0, interval: 0, misses: 0, streak: 0 })
// A model may paste its source sentence, including the answer, ahead of the question.
// Strip an explicit quotation prefix or turn copied answer text into a visible blank.
export function previewQuestion(question: string, back: string, quote?: string) {
  const answer = back.trim().replace(/[。．.!！?？]+$/u, '')
  const visible = readable(answer)
  const explicit = (text: string) => visible.length > 1 && readable(text).includes(visible)
  let front = question.trim()
  if (quote && front.includes(quote)) {
    const suffix = front.slice(front.indexOf(quote) + quote.length).replace(/^[\s”’」』）)]+/u, '')
    const prefix = front.slice(0, front.indexOf(quote))
    if (
      suffix.length >= 5 &&
      /^(?:(?:课堂|讲义|课程|材料)?(?:原句|原话|原文|引用|摘录))?[：: “「『‘]*$/u.test(prefix)
    )
      front = suffix
  }
  if (explicit(front)) {
    front = front.replaceAll(answer, '〔　　　〕')
    if (explicit(front) || !/[\p{L}\p{N}]/u.test(front))
      throw Error('问题已经包含完整答案，请将答案和原句留在背面。')
  }
  return front
}
export const fresh = (item: CardDraft): Card => ({
  ...cleanDraft(item),
  id: crypto.randomUUID(),
  score: emptyScore(),
})
export const cardFace = ({ front, back, hint, source, quote, tags }: Card): CardFace => ({
  front,
  back,
  hint,
  source,
  quote,
  tags: [...tags],
})
export function updateCards(deck: Deck, values: CardDraft[], editing?: string): Deck {
  if (!values.length) throw Error('请先选取卡片。')
  if (editing && (values.length !== 1 || !deck.cards.some((c) => c.id === editing)))
    throw Error('原卡片已经变化，请重新选择。')
  if (deck.cards.length + values.length - (editing ? 1 : 0) > limits.cards)
    throw Error('每组最多 3,000 张，请减少本批卡片或新建卡组。')
  const keys = new Set(deck.cards.filter((c) => c.id !== editing).map(signature))
  const clean = values.map(cleanDraft)
  for (const card of clean) {
    const key = signature(card)
    if (keys.has(key)) throw Error('同一组里已有问题和答案都相同的卡片，请核对。')
    keys.add(key)
  }
  const cards = editing
    ? deck.cards.map((c) => (c.id === editing ? { ...c, ...clean[0] } : c))
    : deck.cards.concat(clean.map(fresh))
  return { ...deck, cards }
}
export function newDeck(title: string, items: CardDraft[] = []): Deck {
  const now = Date.now()
  const deck = {
    id: crypto.randomUUID(),
    title: title.trim(),
    created: now,
    updated: now,
    cards: [],
    log: [],
  }
  return items.length ? updateCards(deck, items) : deck
}
export const due = (card: Card, now = Date.now()) =>
  !card.paused && (!card.score.due || card.score.due <= now)
export const missed = (card: Card) => card.score.last === 'again' || card.score.last === 'hard'
export function describe(deck: Deck): Index {
  const { cards, ...meta } = deck
  const active = cards.filter((c) => !c.paused)
  const upcoming = active.flatMap((c) => (c.score.due ? [c.score.due] : [])).sort((a, b) => a - b)
  return {
    ...meta,
    ids: cards.map((c) => c.id),
    available: active.length,
    due: upcoming,
    fresh: active.length - upcoming.length,
  }
}
export const dueCount = (book: Index, now: number) => book.fresh + book.due.filter((t) => t <= now).length
export const dueLabel = (card: Card, now = Date.now()) => {
  if (card.paused) return '暂停'
  if (!card.score.due) return '新卡'
  if (card.score.due <= now) return '待复习'
  if (card.score.due - now < 3600000) return Math.ceil((card.score.due - now) / 60000) + ' 分钟后'
  return dateKey(new Date(card.score.due))
}
export const preferences: PracticeConfig = {
  drill: 'due',
  method: 'recall',
  tag: '',
  max: 20,
  reverse: false,
  shuffle: false,
}
function earliest(c: Card) {
  return c.score.due || Number.MAX_SAFE_INTEGER
}
export function queue(cards: Card[], option: PracticeConfig, now: number) {
  const active = cards.filter((c) => !c.paused && (!option.tag || c.tags.includes(option.tag)))
  const tasks = active.filter((c) =>
    option.drill === 'due'
      ? due(c, now)
      : option.drill === 'mistakes'
        ? missed(c)
        : option.drill === 'stars'
          ? c.pinned
          : true,
  )
  if (option.shuffle) return mix(tasks).slice(0, option.max)
  if (option.drill === 'due') tasks.sort((a, b) => earliest(a) - earliest(b))
  return tasks.slice(0, option.max)
}
export function mix<T>(items: T[]): T[] {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const n = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[n]] = [copy[n], copy[i]]
  }
  return copy
}
// A transparent local schedule. No optimisation model, remote grading or device alerts.
// A second review on the same calendar day should not compound the interval.
const initial = (score: Score, now: number) =>
  score.reviewed !== undefined && dateKey(new Date(score.reviewed)) === dateKey(new Date(now))
    ? score.dayStart || 0
    : score.interval
export function interval(score: Score, grade: Grade, now = Date.now()) {
  if (grade === 'again') return 0
  const old = initial(score, now)
  if (grade === 'hard') return Math.max(1, Math.ceil(old * 0.65))
  if (grade === 'easy') return Math.min(365, Math.max(4, Math.ceil(old * 2.65)))
  return Math.min(365, Math.max(2, Math.round(old * 1.9)))
}
export function dayScore(day: string): Day {
  return { day, again: 0, hard: 0, good: 0, easy: 0 }
}
export const total = (log: Day) => grades.reduce((n, g) => n + log[g], 0)
export function mark(deck: Deck, id: string, grade: Grade, now: number): Deck {
  const day = dateKey(new Date(now))
  const count = deck.log.find((item) => item.day === day) || dayScore(day)
  const next = { ...count, [grade]: count[grade] + 1 }
  const log = [...deck.log.filter((item) => item.day !== day), next]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-366)
  const cards = deck.cards.map((c) => {
    if (c.id !== id) return c
    const days = interval(c.score, grade, now)
    const again = grade === 'again'
    const score: Score = {
      last: grade,
      interval: days,
      dayStart: again ? 0 : initial(c.score, now),
      attempts: c.score.attempts + 1,
      misses: c.score.misses + Number(again),
      streak: again ? 0 : c.score.streak + 1,
      reviewed: now,
      due: again ? now + 600000 : dateAt(addDays(day, days), '00:00').getTime(),
    }
    return { ...c, score }
  })
  return { ...deck, cards, log }
}
export function daily(entries: Index[], now: number) {
  const today = dateKey(new Date(now))
  const days = Array.from({ length: 7 }, (_, i) => dayScore(addDays(today, i - 6)))
  for (const entry of entries)
    for (const row of entry.log) {
      const out = days.find((s) => s.day === row.day)
      if (out) for (const g of grades) out[g] += row[g]
    }
  return days
}
export function choices(cards: Card[], c: Card, reverse: boolean) {
  const main = reverse ? 'back' : 'front'
  const answer = reverse ? 'front' : 'back'
  if (c[answer].length > 300) return []
  const side = readable(c[main])
  if (cards.some((x) => x.id !== c.id && !x.paused && readable(x[main]) === side)) return []
  const candidates = mix(cards.filter((x) => x.id !== c.id && !x.paused && x[answer].length <= 300))
  const tags = new Set(c.tags)
  const numeric = (text: string) => /^[+\-\d０-９.]+\s*[\p{Letter}%％]{0,6}[。.]?$/u.test(text.trim())
  const kind = numeric(c[answer])
  const score = (x: Card) =>
    (x.tags.some((t) => tags.has(t)) ? 4 : 0) +
    (kind === numeric(x[answer]) ? 2 : 0) +
    (Math.abs(x[answer].length - c[answer].length) < Math.max(4, c[answer].length * 0.5) ? 1 : 0)
  const rank = new Map(candidates.map((item) => [item, score(item)]))
  candidates.sort((a, b) => rank.get(b)! - rank.get(a)!)
  const list = [c[answer]]
  const known = new Set([readable(c[answer])])
  for (const item of candidates) {
    const k = readable(item[answer])
    if (known.has(k)) continue
    list.push(item[answer])
    known.add(k)
    if (list.length === 4) break
  }
  return list.length === 4 ? mix(list) : []
}
