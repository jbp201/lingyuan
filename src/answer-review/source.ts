import type { ChatEntry, Thread } from '../core/types'
import { cleaned, privateReason, usable } from '../conversation-context/policy'
import type { AnswerRef, ReviewSpan, TeamRecord } from '../team/contracts'

export const textLimit = 48_000
export const partLimit = 320
export type Subject = {
  target: AnswerRef
  question: string
  answer: string
  model?: string
  at: number
  changed: boolean
}
export type Excerpts = { question: string; answer: string; includeQuestion: boolean }
export type Part = { tag: string; text: string; side: 'Q' | 'A' }
export type Slice = {
  prompt: string
  spans: ReviewSpan[]
  changed: boolean
  questions: number
  answers: number
}

function permitted(m: ChatEntry) {
  const reason = privateReason(m)
  if (reason === 'window' || reason === 'remote') return false
  return !m.writing && !m.writingResult && !m.planStep && !(m.role === 'user' && m.plan)
}
function pair(thread: Thread, answer: string) {
  if (thread.origin || thread.sourceUnavailable) return
  const i = thread.entries.findIndex((m) => m.id === answer)
  if (i < 1) return
  const reply = thread.entries[i],
    question = thread.entries[i - 1]
  if (
    reply.role !== 'assistant' ||
    reply.state !== 'done' ||
    question.role !== 'user' ||
    (question.state && question.state !== 'done') ||
    !permitted(reply) ||
    !permitted(question) ||
    !reply.text.trim() ||
    !question.text.trim()
  )
    return
  return { reply, question }
}
export function canReviewAnswer(thread: Thread, entry: ChatEntry) {
  return entry.role === 'assistant' && entry.state === 'done' && !!pair(thread, entry.id)
}
export function sameTarget(a: AnswerRef | undefined, b: AnswerRef) {
  return !!a && a.thread === b.thread && a.answer === b.answer && a.question === b.question
}

/** Read only the two explicit text fields. No attachment bodies, context
 * recap, thinking, tool payloads, workspace, project or account settings. */
export function capture(thread: Thread, id: string): Subject {
  const items = pair(thread, id)
  if (!items) throw Error('只能复核当前设备上已完成的普通问答。')
  const { reply, question } = items
  const q = cleaned(question.text),
    a = cleaned(reply.text)
  return {
    target: { thread: thread.id, question: question.id, answer: reply.id },
    question: usable(q) ? q : '',
    answer: usable(a) ? a : '',
    model: reply.model,
    at: reply.at,
    changed: q !== question.text.trim() || a !== reply.text.trim(),
  }
}

export function initialText(s: Subject): Excerpts {
  return { question: s.question, answer: s.answer, includeQuestion: !!s.question }
}

function split(value: string) {
  const out: string[] = []
  for (const line of value.split(
    /\r?\n+|(?<=[。！？])(?=[^”’!！?？。」』】》）])|(?<=[.!?])\s+(?=[A-Z])/u,
  )) {
    let remaining = line.trim()
    if (!remaining || !usable(remaining)) continue
    while (remaining.length > 640) {
      let end = 640
      const first = remaining.slice(0, end)
      const edge = Math.max(first.lastIndexOf('；'), first.lastIndexOf('，'), first.lastIndexOf(' '))
      if (edge >= 280) end = edge + 1
      if (/[\uD800-\uDBFF]/u.test(remaining[end - 1])) end--
      out.push(remaining.slice(0, end).trimEnd())
      remaining = remaining.slice(end).trimStart()
    }
    if (remaining) out.push(remaining)
  }
  return out
}

/** Store offsets into the one approved prompt. Tags are local to this
 * review and unrelated to document citations or external evidence. */
export function prepareText(input: Excerpts): Slice {
  const raw = input.includeQuestion ? input.question.trim() : ''
  const body = input.answer.trim()
  if (raw.length + body.length > textLimit)
    throw Error('问题与回答合计最多 48,000 字符。请保留需要核对的摘录。')
  const q = cleaned(raw),
    a = cleaned(body)
  const questions = split(q),
    answers = split(a)
  if (!answers.length) throw Error('请保留一段可以核对的回答正文。')
  if (input.includeQuestion && !questions.length)
    throw Error('未找到可带入的原问题。可关闭「带上原问题」。')
  if (questions.length + answers.length > partLimit) throw Error('句段超过 320 条，请缩小复核范围。')
  let prompt = ''
  const spans: ReviewSpan[] = []
  for (const [side, lines] of [
    ['Q', questions],
    ['A', answers],
  ] as const) {
    for (const [index, text] of lines.entries()) {
      const tag = side + (index + 1)
      prompt += (prompt ? '\n' : '') + '[' + tag + '] '
      const from = prompt.length
      prompt += text
      spans.push({ tag, from, to: prompt.length })
    }
  }
  return {
    prompt,
    spans,
    changed: raw !== q || body !== a,
    questions: questions.length,
    answers: answers.length,
  }
}
export function partsOf(doc: TeamRecord): Part[] {
  const record = doc.answerReview
  if (record?.version !== 1 || !Array.isArray(record.spans) || record.spans.length > partLimit) return []
  let pos = 0
  const counts = { Q: 0, A: 0 }
  const parts: Part[] = []
  for (const span of record.spans) {
    if (!span || !/^([QA])[1-9]\d{0,2}$/.test(span.tag)) return []
    const side = span.tag[0] as 'Q' | 'A'
    if (span.tag !== side + ++counts[side] || (side === 'Q' && counts.A)) return []
    const head = (pos ? '\n' : '') + '[' + span.tag + '] '
    if (
      !Number.isSafeInteger(span.from) ||
      !Number.isSafeInteger(span.to) ||
      span.from !== pos + head.length ||
      doc.prompt.slice(pos, span.from) !== head ||
      span.to <= span.from ||
      span.to > doc.prompt.length
    )
      return []
    const text = doc.prompt.slice(span.from, span.to)
    if (/[\r\n]/.test(text)) return []
    parts.push({ tag: span.tag, side, text })
    pos = span.to
  }
  return pos === doc.prompt.length && counts.A ? parts : []
}

export function sourceFor(subject: Subject, part: Part) {
  const original = part.side === 'A' ? subject.answer : subject.question
  const at = original.indexOf(part.text)
  if (at < 0) return
  const repeated = original.indexOf(part.text, at + 1) >= 0
  let left = Math.max(0, at - 90)
  const end = at + part.text.length
  let right = Math.min(original.length, end + 90)
  if (left > 0 && /[\uDC00-\uDFFF]/u.test(original[left])) left--
  if (right < original.length && /[\uD800-\uDBFF]/u.test(original[right - 1])) right++
  return {
    before: (left ? '…' : '') + original.slice(left, at),
    after: original.slice(end, right) + (right < original.length ? '…' : ''),
    repeated,
  }
}
