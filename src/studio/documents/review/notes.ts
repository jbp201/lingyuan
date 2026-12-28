import {
  uid,
  type Paper,
  type PaperReview,
  type PaperVersion,
  type ReviewAnchor,
  type ReviewDecision,
  type ReviewThread,
} from '../../model'

export const statuses: Record<ReviewDecision, string> = {
  open: '待处理',
  accepted: '已采纳',
  declined: '未采纳',
  resolved: '已处理',
}
export const origins = { manual: '本机批注', word: 'Word 批注', tracked: 'Word 修订' }
export const reviewOf = (paper: Paper): PaperReview => paper.review || { threads: [], versions: [] }
export const maxVersions = 20
export const maxHistory = 8_000_000
export const maxThreads = 1200
export function selectedRange(text: string, from: number, to: number) {
  let start = Math.max(0, Math.min(from, text.length)),
    end = Math.max(start, Math.min(to, text.length))
  if (start === end) {
    start = text.lastIndexOf('\n', Math.max(-1, start - 1)) + 1
    const next = text.indexOf('\n', end)
    end = next < 0 ? text.length : next
  }
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  return { start, end, quote: text.slice(start, end) }
}
export function anchorAt(text: string, start: number, length: number): ReviewAnchor {
  return {
    start,
    quote: text.slice(start, start + length),
    before: text.slice(Math.max(0, start - 36), start),
    after: text.slice(start + length, start + length + 36),
  }
}
export function anchored(text: string, anchor: ReviewAnchor) {
  const { start, quote } = anchor
  return (
    !anchor.detached &&
    start >= 0 &&
    start <= text.length &&
    text.slice(start, start + quote.length) === quote
  )
}
export function sourceLine(text: string, start: number) {
  let line = 1
  for (let i = 0; i < Math.min(text.length, start); i++) if (text[i] === '\n') line++
  return line
}

/** Equal wording in several places is not enough to attach a mentor's comment. */
export function locateQuote(text: string, quote: string, before = '', after = ''): ReviewAnchor {
  if (quote) {
    const at = text.indexOf(quote)
    if (at >= 0 && text.indexOf(quote, at + 1) < 0) return anchorAt(text, at, quote.length)
    if (at >= 0 && (before || after)) {
      const context = before + quote + after
      const near = text.indexOf(context)
      if (near >= 0 && text.indexOf(context, near + 1) < 0)
        return anchorAt(text, near + before.length, quote.length)
    }
  }
  return { start: 0, quote, before, after, detached: true }
}

/** Ordinary typing shifts intact anchors. Overlapping edits require an explicit new selection. */
export function shiftReview(review: PaperReview, previous: string, next: string): PaperReview {
  if (!review.threads.length || previous === next) return review
  let first = 0,
    oldEnd = previous.length,
    end = next.length
  while (first < oldEnd && first < end && previous[first] === next[first]) first++
  while (oldEnd > first && end > first && previous[oldEnd - 1] === next[end - 1]) {
    oldEnd--
    end--
  }
  const delta = end - oldEnd
  const threads = review.threads.map((thread) => {
    const a = thread.anchor
    if (a.detached) return thread
    const position = a.start + a.quote.length <= first ? a.start : a.start >= oldEnd ? a.start + delta : -1
    if (position >= 0 && next.slice(position, position + a.quote.length) === a.quote)
      return { ...thread, anchor: anchorAt(next, position, a.quote.length) }
    // Only an unchanged, unique surrounding passage can cross a multi-edit operation.
    const complete = a.before + a.quote + a.after
    const at = complete && next.indexOf(complete)
    if (typeof at === 'number' && at >= 0 && next.indexOf(complete, at + 1) < 0 && (a.before || a.after))
      return { ...thread, anchor: anchorAt(next, at + a.before.length, a.quote.length) }
    return { ...thread, anchor: { ...a, detached: true } }
  })
  return { ...review, threads }
}

export function saveVersion(paper: Paper, name: string, checkpoint = false): Paper {
  const review = reviewOf(paper)
  if (checkpoint && review.versions.some((v) => v.text === paper.text)) return paper
  if (
    review.versions.length >= maxVersions ||
    review.versions.reduce((n, v) => n + v.text.length, paper.text.length) > maxHistory
  )
    throw new Error('版本空间已满，请先备份作品，再移除不需要的旧版本。')
  const entry: PaperVersion = {
    id: uid(),
    name: name.trim() || '手动版本',
    created: Date.now(),
    text: paper.text,
    checkpoint,
  }
  return { ...paper, review: { ...review, versions: [entry, ...review.versions] } }
}
export function checkpoint(paper: Paper, name: string) {
  const latest = reviewOf(paper).versions[0]
  if (latest?.checkpoint && Date.now() - latest.created < 15 * 60_000) return paper
  return saveVersion(paper, name, true)
}

export function reviseThread(paper: Paper, id: string, patch: Partial<ReviewThread>): Paper {
  const review = reviewOf(paper)
  return {
    ...paper,
    review: { ...review, threads: review.threads.map((t) => (t.id === id ? { ...t, ...patch } : t)) },
  }
}
export function addThread(paper: Paper, thread: ReviewThread): Paper {
  const baseline =
    !paper.review?.versions.length && paper.text.length <= maxHistory
      ? saveVersion(paper, '首次批注前', true)
      : paper
  const review = reviewOf(baseline)
  if (review.threads.length >= maxThreads) throw new Error('当前文稿的批注较多，请拆分后再添加。')
  return { ...baseline, review: { ...review, threads: [thread, ...review.threads] } }
}

export function decide(paper: Paper, thread: ReviewThread, status: ReviewDecision): Paper {
  const fresh = reviewOf(paper).threads.find((t) => t.id === thread.id)
  if (!fresh) throw new Error('批注已变化，请重新打开审阅。')
  const undoing = status === 'open' && fresh.status === 'accepted'
  if (status !== 'accepted' && !undoing)
    return reviseThread(paper, fresh.id, { status, decided: status === 'open' ? undefined : Date.now() })
  const { anchor } = fresh
  const replacement = undoing ? fresh.appliedFrom : fresh.suggestion
  if (
    !anchored(paper.text, anchor) ||
    replacement === undefined ||
    (undoing && anchor.quote !== fresh.suggestion)
  )
    throw new Error('批注位置已变化，请先选中当前对应的文字，再重新关联。')
  const before = checkpoint(paper, undoing ? '撤回采纳前' : '本轮审阅前')
  const text =
    paper.text.slice(0, anchor.start) + replacement + paper.text.slice(anchor.start + anchor.quote.length)
  const review = shiftReview(reviewOf(before), before.text, text)
  return reviseThread({ ...before, text, review }, fresh.id, {
    anchor: anchorAt(text, anchor.start, replacement.length),
    appliedFrom: undoing ? undefined : anchor.quote,
    status,
    decided: undoing ? undefined : Date.now(),
  })
}

export function responseText(title: string, paper: Paper) {
  const review = reviewOf(paper)
  return [
    '# ' + title + ' · 逐条修改说明',
    '',
    '共 ' +
      review.threads.length +
      ' 条意见，尚有 ' +
      review.threads.filter((t) => t.status === 'open').length +
      ' 条待处理。',
    ...review.threads.flatMap((thread, i) => [
      '',
      '## ' + (i + 1) + '. ' + thread.author + ' · ' + statuses[thread.status],
      '',
      '意见　' + thread.message,
      '',
      '批注时原文　' + (thread.original || '〔插入点〕'),
      ...(thread.suggestion !== undefined
        ? ['', '建议　' + (thread.suggestion || '〔删除所选文字〕')]
        : []),
      ...(anchored(paper.text, thread.anchor)
        ? [
            '',
            '当前第 ' +
              sourceLine(paper.text, thread.anchor.start) +
              ' 行　' +
              (thread.anchor.quote || '〔已删除〕'),
          ]
        : ['', '当前定位　待人工核对']),
      ...thread.replies.flatMap((reply) => ['', reply.author + '　' + reply.text]),
    ]),
  ].join('\n')
}
