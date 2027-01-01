import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { ChatEntry } from '../core/types'
import type { Tool, ToolArgs } from '../engine/contracts'
import { materialSchema, validSelection } from './segment-mode'
import type { Query, Range } from './segments/engine'

function signature(id: string, position: number, text: string) {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([id, position, text]))))
}
export function segmentsFor(user: ChatEntry, position: number) {
  const file = user.attachments?.filter((f) => !!f.text && !f.analysis)[position - 1]
  return file?.onDemand && file.text && file.reuse === false ? file : undefined
}

function unpack(args: ToolArgs): Query {
  const { op, term, line, column, offset } = args
  if (op !== 'read' && op !== 'locate' && op !== 'outline') throw Error('查阅方式无效。')
  if (op === 'locate' && (typeof term !== 'string' || !term.trim())) throw Error('请提供明确的查找短语。')
  if (
    (op !== 'locate' && term !== undefined) ||
    (op !== 'read' && (line !== undefined || column !== undefined)) ||
    (column !== undefined && line === undefined) ||
    (line !== undefined && offset !== undefined)
  )
    throw Error('请按一种定位方式查找。行列和字符位置不能混用。')
  return {
    op,
    term: term as string | undefined,
    line: line as number | undefined,
    column: column as number | undefined,
    offset: offset as number | undefined,
  }
}

export function materialTool(user: ChatEntry, active: () => boolean): Tool {
  let batch = 0
  const sent = new Set<string>()
  const title = { locate: '查找段落', outline: '查看章节', read: '核对原文' }
  function select(args: ToolArgs) {
    if (!active() || !validSelection(user)) throw Error('本次材料查阅已结束。')
    const n = Number(args.document)
    const file = segmentsFor(user, n)
    if (!file?.text) throw Error('仅可查阅本次标注【按需查阅】的材料，不能读取其他附件或先前文档。')
    return { n, text: file.text, q: unpack(args) }
  }
  return {
    ...materialSchema,
    async prepare(args, ctx) {
      ctx.signal.throwIfAborted()
      const { n, q } = select(args)
      return { summary: '材料 D' + n + ' · ' + title[q.op] }
    },
    async execute(args, ctx) {
      const budget = Math.min(ctx.outputChars ?? 4000, 4000)
      if (budget < 256) throw Error('回执空间不足，请一次只查一项。')
      ctx.signal.throwIfAborted()
      const { locate } = await import('./segments/engine')
      ctx.signal.throwIfAborted()
      const { text, q, n } = select(args)
      const answer = locate(text, q, budget)
      if (answer.text.length > budget) throw Error('本次内容过长，请缩小查阅范围。')
      const reply = JSON.parse(answer.text)
      if (typeof reply.error === 'string') return { ok: false, text: reply.error }
      const ranges = answer.ranges.slice(0, 8).map((r, i) => {
        const hit = reply.items?.[i]?.hit
        const point = [r.from, r.to, r.line, r.column]
        if (Number.isSafeInteger(hit) && hit >= r.from && hit < r.to) point.push(hit)
        return point
      })
      // Identical calls in a single model response see the same immutable source.
      // Do not send the excerpt twice. Never refer to a different request batch.
      if (batch !== ctx.round) {
        sent.clear()
        batch = ctx.round
      }
      const key = n + '\n' + answer.text
      if (ranges.length && sent.has(key))
        return {
          text: JSON.stringify({
            document: n,
            op: q.op,
            duplicate: true,
            note: '与同批前一条查阅结果一致。请复用该处行列和原文。',
          }),
        }
      sent.add(key)
      return {
        text: answer.text,
        reference: ranges.length
          ? 'segment:' + JSON.stringify([n, signature(user.id, n, text), ranges])
          : undefined,
      }
    },
  }
}

export function usedSegments(user: ChatEntry, answer: ChatEntry) {
  if (!validSelection(user) || answer.origin || answer.contextForeign || answer.sentBy || answer.windowTask)
    return []
  const read = new Map<number, { name: string; text: string; ranges: Range[]; mark: string }>()
  for (const s of answer.steps ?? []) {
    if (
      s.name !== materialSchema.name ||
      s.risk !== 'read' ||
      s.status !== 'success' ||
      !s.reference?.startsWith('segment:')
    )
      continue
    try {
      const [n, hash, rows] = JSON.parse(s.reference.slice(8))
      if (
        !Number.isSafeInteger(n) ||
        n < 1 ||
        n > 10 ||
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 8
      )
        continue
      const file = segmentsFor(user, n)
      const text = file?.text
      if (!text || !file) continue
      let item = read.get(n)
      if (!item) {
        const mark = signature(user.id, n, text)
        if (hash !== mark) continue
        item = { name: file.name, text, ranges: [], mark }
        read.set(n, item)
      }
      if (hash !== item.mark) continue
      for (const row of rows) {
        if (!Array.isArray(row) || ![4, 5].includes(row.length) || !row.every(Number.isSafeInteger))
          continue
        const [from, to, line, column, point] = row
        if (to <= from || from < 0 || to > text.length || to - from > 4000 || line < 1 || column < 1)
          continue
        const hit = point >= from && point < to ? point : undefined
        item.ranges.push({ from, to, line, column, hit })
      }
    } catch {
      continue
    }
  }
  // Overlapping excerpts are often returned by a phrase search followed by
  // a line lookup. Merge only their literal union. Never bridge a gap.
  for (const item of read.values()) {
    const merged: Range[] = []
    for (const part of item.ranges.sort((a, b) => a.from - b.from || a.to - b.to)) {
      const previous = merged.at(-1)
      if (previous && part.from < previous.to && part.to - previous.from <= 4000) {
        previous.to = Math.max(previous.to, part.to)
        if (part.hit !== undefined && (previous.hit === undefined || part.hit < previous.hit))
          previous.hit = part.hit
      } else merged.push({ ...part })
    }
    item.ranges = merged
  }
  return [...read.entries()].filter(([, s]) => s.ranges.length > 0)
}
