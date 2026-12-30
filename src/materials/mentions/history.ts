import type { ChatEntry, Thread } from '../../core/types'
import { cleaned, excerpt, protectedTurn, usable } from '../../conversation-context/policy'
import { editable } from '../../share-pictures/privacy'
import { maxEditable, noUrl } from '../../share-pictures/model'
import type { Source } from './catalog'

// Local, ephemeral picker identifiers. Neither these ids nor a session URI
// are ever passed to the attachment, the model or the input parser.
export type Origin = { thread: string; answer?: string; bodyQuery?: string; score?: number }
export type Destination = { thread?: string; folder?: string; project?: string }
export type Speech = { id: string; at: number; role: 'user' | 'assistant'; text: string }
export type Turn = { key: string; at: number; items: Speech[] }
export type Transcript = { title: string; turns: Turn[] }

export function localThread(t: Thread) {
  return (
    !!t?.id &&
    !t.origin &&
    !t.originNode &&
    !t.remoteSpace &&
    !t.originAt &&
    !t.private &&
    !t.archived &&
    !t.sharedPlan &&
    !t.historyGaps?.length &&
    !t.historyWait &&
    !t.sourceUnavailable &&
    !t.needsShare &&
    Array.isArray(t.entries)
  )
}
function allowed(m: ChatEntry) {
  return (
    !!m?.id &&
    !m.sentBy &&
    !m.origin &&
    !m.contextForeign &&
    !m.queueTarget &&
    !m.interrupted &&
    !m.approval &&
    !m.sharedSources?.length &&
    !(m.role === 'user' && m.plan) &&
    !protectedTurn(m)
  )
}
// Decide on BOTH sides before looking at either body. Queued inputs and
// orphan answers cannot be paired with a different question. Only the two
// public text fields participate, never attachments, tool output or reasoning.
function paired(q?: ChatEntry, a?: ChatEntry): q is ChatEntry {
  return (
    q?.role === 'user' &&
    a?.role === 'assistant' &&
    (!q.state || q.state === 'done') &&
    a.state === 'done' &&
    allowed(q) &&
    allowed(a)
  )
}
export function* turns(thread: Thread) {
  const log = thread.entries
  for (let i = log.length - 1; i > 0; i--) {
    const a = log[i],
      q = log[i - 1]
    if (paired(q, a)) {
      yield { q, a }
      i--
    }
  }
}

const neutral = (s: string) => s.replace(/\b[a-z][\w+.-]{1,28}:\/\/[^\s<>"'，。；？！）\]]+/gi, noUrl)
const clean = (entry: ChatEntry) => {
  if (typeof entry.text !== 'string') return ''
  const body = neutral(excerpt(entry))
  return usable(body) ? body : ''
}
// Preserve the existing single-reply workflow including ordinary code
// blocks. Remove private markup before the old editable preview opens.
function single(entry: ChatEntry, preview = false): string {
  if (typeof entry.text !== 'string') return ''
  const value = entry.text.slice(0, preview ? 10000 : maxEditable)
  try {
    const body = editable(
      value.replace(
        /<(tool_call|tool_result|function_call|reasoning_content|system)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
        '',
      ),
    ).trim()
    if (preview && !usable(body) && entry.text.length > value.length) return single(entry).slice(0, 10000)
    return usable(body) ? body : ''
  } catch {
    return ''
  }
}
function titleFor(thread: Thread) {
  // A thread title can be derived from a hidden first question or a remote
  // submission. Show a neutral label if provenance cannot be established.
  const log = thread.entries
  if (paired(log[0], log[1]) && !log.some((m) => !allowed(m) || m.state === 'queued')) {
    const name = neutral(cleaned(thread.title)).replace(/\s+/g, ' ').slice(0, 120)
    if (usable(name)) return name
  }
  return '本机对话'
}
export function hasHistory(threads: Thread[]) {
  for (const thread of threads) {
    if (!localThread(thread)) continue
    for (const { q, a } of turns(thread)) if (clean(q) || clean(a)) return true
  }
  return false
}
export function readTranscript(thread: Thread | undefined): Transcript {
  if (!thread || !localThread(thread)) throw Error('此对话已不可用，请重新选择。')
  const rows: Turn[] = []
  const ids = new Set<string>()
  for (const { q, a } of turns(thread)) {
    const items: Speech[] = []
    for (const entry of [q, a]) {
      if (!entry.id || ids.has(entry.id)) throw Error('消息来源不完整，请在原对话核对。')
      ids.add(entry.id)
      const text = clean(entry)
      if (text) items.push({ id: entry.id, role: entry.role, at: entry.at, text })
    }
    if (items.length) rows.push({ key: a.id, at: q.at, items })
  }
  if (!rows.length) throw Error('没有可引用的本机问答。')
  return { title: titleFor(thread), turns: rows.reverse() }
}
export function currentTranscript(snapshot: Transcript, current: Thread | undefined) {
  try {
    const live = readTranscript(current)
    if (snapshot.title !== live.title || live.turns.length < snapshot.turns.length) return false
    return snapshot.turns.every((turn, i) => {
      const now = live.turns[i]
      return (
        turn.key === now.key &&
        turn.items.length === now.items.length &&
        turn.items.every((item, j) => {
          const next = now.items[j]
          return (
            item.id === next.id && item.at === next.at && item.role === next.role && item.text === next.text
          )
        })
      )
    })
  } catch {
    return false
  }
}
export function readReply(thread: Thread | undefined, answer: string, name: string) {
  if (!thread || !localThread(thread) || titleFor(thread) !== name) return ''
  for (const { a } of turns(thread)) if (a.id === answer) return single(a)
  return ''
}

export const normal = (v: string) => v.normalize('NFKC').toLocaleLowerCase()
export const wordsFor = (term: string) => normal(term).trim().split(/\s+/).filter(Boolean)
export function sample(text: string, position = 0) {
  const start = Math.max(0, Math.min(position, text.length) - 32)
  const value = text
    .slice(start, start + 132)
    .replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')
    .replace(/\s+/g, ' ')
  return (start ? '…' : '') + value + (start + 132 < text.length ? '…' : '')
}
export function matchesTurn(items: Speech[], words: string[]) {
  if (!words.length) return true
  const body = items.map((item) => normal(item.text))
  return words.every((word) => body.some((s) => s.includes(word)))
}

function findBody(q: ChatEntry, a: ChatEntry, words: string[]) {
  const first = clean(q)
  if (!words.length) {
    const answer = first ? '' : clean(a)
    return first ? '问 · ' + sample(first) : answer ? '答 · ' + sample(answer) : ''
  }
  const question = normal(first)
  const missing = words.filter((word) => !question.includes(word))
  if (!missing.length) return '问 · ' + sample(first, question.indexOf(words[0]))
  const text = clean(a)
  const answer = normal(text)
  return missing.every((word) => answer.includes(word))
    ? '答 · ' + sample(text, answer.indexOf(missing[0]))
    : ''
}

function rank(title: string, words: string[], label: string): number[] {
  const name = normal(title)
  return words.map((word) =>
    name === word
      ? 90
      : name.startsWith(word)
        ? 65
        : name.includes(word)
          ? 44
          : label.includes(word)
            ? 24
            : 0,
  )
}
function inside(t: Thread, where: Destination) {
  return (
    (!!where.project && where.project === t.project) || (!!where.folder && t.workspace?.id === where.folder)
  )
}

// Called incrementally by the picker. Searching a thread never constructs a
// combined transcript. Keep just one small local match per conversation.
export function* historyRows(
  threads: Thread[],
  where: Destination,
  term: string,
  group: string,
  cache = new WeakMap<ChatEntry, string>(),
) {
  const words = wordsFor(term)
  const chats = group === '对话' || (group !== '回复' && !!words.length)
  const replies = group !== '对话'
  const rows: Source[] = []
  let count = 0
  const recent = threads
    .filter((t) => localThread(t) && (group !== '本项目' || inside(t, where)))
    .sort((a, b) => b.updated - a.updated)
  for (const t of recent) {
    yield
    if (!chats && count >= 700) break
    const name = titleFor(t)
    const project = inside(t, where)
    const sameFolder = !!where.folder && t.workspace?.id === where.folder
    const label = '对话' + (t.id === where.thread ? ' · 当前' : sameFolder ? ' · 同文件夹' : '')
    const scores = rank(name, words, label)
    const need = words.filter((_, i) => !scores[i])
    let preview = '',
      time = 0
    for (const { q, a } of turns(t)) {
      yield
      // Single answers stay available as individual previews from the same @
      // list. The original 700-entry ceiling does not cap conversation search.
      if (replies && count < 700) {
        // The normal picker searches the first 10,000 characters. Keep that
        // preview only while open and re-read the complete reply on selection.
        const text = cache.get(a) ?? single(a, true)
        cache.set(a, text)
        if (text) {
          count++
          rows.push({
            key: 'answer:' + a.id,
            name,
            label: '回复',
            group: '回复',
            time: a.at,
            content: text,
            project,
            origin: { thread: t.id, answer: a.id },
          })
        }
      }
      if (chats && !preview) {
        // A multi-word search must resolve to a turn that can actually be
        // opened by the in-dialog filter, not a mix of unrelated turns.
        preview = findBody(q, a, need)
        time = a.at
      }
      if ((!replies || count >= 700) && (!chats || preview)) break
    }
    if (chats && preview) {
      const score =
        scores.reduce((n, w) => n + w, 0) + need.length * 8 + (project ? 12 : 0) + (words.length ? 4 : 0)
      const bodyQuery = need.join(' ')
      rows.push({
        key: 'dialogue:' + t.id,
        name,
        label,
        group: '对话',
        time,
        content: preview,
        project,
        origin: { thread: t.id, bodyQuery, score },
      })
    }
  }
  return rows
}
