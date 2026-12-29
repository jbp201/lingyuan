import { useMemo, useState } from 'react'
import { Check, ChevronLeft, PenLine, Quote } from 'lucide-react'
import { safeError, short } from '../core/app'
import { Modal, IconButton, Spinner, errorCaption } from '../ui/primitives'
import type { CardDraft, CardFace } from './types'
import { signature, uniqueTags } from './core'
import Editor, { splitTags } from './Editor'

export type Batch = { cards: CardDraft[]; issues: string[]; receipt?: string }
type Props = {
  batch: Batch
  existing: CardFace[]
  accept: (cards: CardDraft[]) => Promise<void>
  back: () => void
  close: () => void
}
export default function Review({ batch, existing, accept, back, close }: Props) {
  const [cards, revise] = useState(batch.cards)
  const [edit, open] = useState<number>()
  const [skip, exclude] = useState(new Set<number>())
  const [tags, tag] = useState('')
  const [page, turn] = useState(0)
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const duplicates = useMemo(() => {
    const keys = new Set(existing.map(signature))
    return cards.map((c, i) => {
      const key = signature(c)
      if (keys.has(key)) return true
      if (!skip.has(i)) keys.add(key)
      return false
    })
  }, [existing, cards, skip])
  const selected = cards.filter((_, i) => !duplicates[i] && !skip.has(i))
  const start = page * 24
  const pages = Math.ceil(cards.length / 24)
  const submit = async () => {
    if (busy) return
    wait(true)
    fail('')
    try {
      await accept(selected.map((c) => ({ ...c, tags: uniqueTags([...c.tags, ...splitTags(tags)]) })))
      close()
    } catch (error) {
      fail(safeError(error))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="核对学习卡片"
      wide
      extra="ly-learn-modal"
      close={() => {
        if (!busy) back()
      }}
      hint={
        batch.receipt
          ? '题目来自模型。已核对原句和答案的字面出处，仍请检查问题、语境和结论。'
          : '勾选后再加入卡组。重复的问答会自动跳过。'
      }
      foot={
        <>
          <button className="btn" onClick={back} disabled={busy}>
            <ChevronLeft size={15} />
            返回
          </button>
          <button className="btn primary" disabled={busy || !selected.length} onClick={() => void submit()}>
            {busy ? <Spinner /> : <Check size={16} />}加入 {selected.length} 张
          </button>
        </>
      }
    >
      <div className="form-stack">
        {batch.receipt && <p className="lys-receipt">{batch.receipt}</p>}
        {!!batch.issues.length && (
          <details className="lys-notes" open={!cards.length}>
            <summary>略过 {batch.issues.length} 条，查看原因</summary>
            {batch.issues.slice(0, 24).map((note, i) => (
              <p key={i}>{note}</p>
            ))}
            {batch.issues.length > 24 && (
              <small>另有 {batch.issues.length - 24} 条未列出。可返回分批整理。</small>
            )}
          </details>
        )}
        {!cards.length && (
          <p className="footnote">没有符合条件的问答。请选择有明确答案的原文，也可手动制卡。</p>
        )}
        {!!cards.length && (
          <>
            <div className="lys-review-tools">
              <input
                className="input"
                aria-label="统一添加标签"
                value={tags}
                onChange={(e) => tag(e.target.value)}
                maxLength={350}
                placeholder="给本次卡片添加标签，可用逗号分开"
              />
              <button
                className="text-btn"
                onClick={() => exclude(selected.length ? new Set(cards.map((_, i) => i)) : new Set())}
              >
                {selected.length ? '取消选择' : '全选'}
              </button>
              {pages > 1 && (
                <select
                  className="input"
                  aria-label="核对页码"
                  value={page}
                  onChange={(e) => turn(+e.target.value)}
                >
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i}>
                      {i + 1} / {pages}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {cards.slice(start, start + 24).map((card, j) => {
              const i = j + start
              return (
                <article key={i} className="lys-review-row">
                  <input
                    type="checkbox"
                    aria-label={'保留卡片 ' + (i + 1)}
                    disabled={duplicates[i]}
                    checked={!duplicates[i] && !skip.has(i)}
                    onChange={(e) => {
                      const next = new Set(skip)
                      if (e.target.checked) next.delete(i)
                      else next.add(i)
                      exclude(next)
                    }}
                  />
                  <div>
                    <b>{card.front}</b>
                    <p>{card.back}</p>
                    {duplicates[i] && <small>问题和答案已存在，可编辑后重新选择</small>}
                    {card.quote && (
                      <blockquote>
                        <Quote size={14} />
                        {card.quote}
                      </blockquote>
                    )}
                    {card.source && <small>{short(card.source, 150)}</small>}
                  </div>
                  <IconButton
                    label={'修改卡片 ' + (i + 1)}
                    icon={PenLine}
                    disabled={busy}
                    onClick={() => open(i)}
                  />
                </article>
              )
            })}
          </>
        )}
        {errorCaption(issue)}
        {edit !== undefined && (
          <Editor
            initial={cards[edit]}
            title="修改待加入的卡片"
            close={() => open(undefined)}
            save={async (next) => revise(cards.map((v, i) => (i === edit ? next : v)))}
          />
        )}
      </div>
    </Modal>
  )
}
