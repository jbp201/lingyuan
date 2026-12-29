import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Check,
  ChevronRight,
  Flag,
  History as HistoryIcon,
  Lightbulb,
  Quote,
  RotateCcw,
  SkipForward,
  Star,
  Undo2,
  X,
} from 'lucide-react'
import { safeError, ui } from '../core/app'
import { IconButton, Modal, Toggle, errorCaption } from '../ui/primitives'
import { choices, grades, gradeNames, interval, mark, queue, readable } from './core'
import { trace } from './sources'
import type {
  Deck,
  Grade,
  PracticeConfig,
  Drill,
  Method,
  Card,
  Score,
  Day,
  Answer,
  ActiveRound as Round,
} from './types'

const scopes: Record<Drill, string> = {
  due: '到期与新卡',
  mistakes: '上次没记住或有点难',
  browse: '整组练习',
  stars: '只练星标',
}
const formats: Record<Method, string> = { recall: '回忆翻面', type: '默写对照', choose: '四选一' }
type StartProps = { deck: Deck; initial: PracticeConfig; start: (value: Round) => void; close: () => void }
export function Prepare({ deck, initial, start, close }: StartProps) {
  const [option, set] = useState(initial)
  const [now] = useState(Date.now)
  const tags = useMemo(() => [...new Set(deck.cards.flatMap((c) => c.tags))], [deck])
  const patch = (part: Partial<PracticeConfig>) => set({ ...option, ...part })
  const pool = useMemo(
    () => queue(deck.cards, { ...option, max: deck.cards.length, shuffle: false }, now),
    [deck, option, now],
  )
  const size = Math.min(pool.length, option.max)
  return (
    <Modal
      extra="ly-learn-modal"
      title="设置本轮练习"
      close={close}
      hint={deck.title}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!size}
            onClick={() =>
              start({ config: option, ids: queue(deck.cards, option, Date.now()).map((c) => c.id) })
            }
          >
            练习 {size} 张<ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lys-options">
          {(Object.entries(scopes) as [Drill, string][]).map(([key, label]) => (
            <button key={key} aria-pressed={option.drill === key} onClick={() => patch({ drill: key })}>
              <b>{label}</b>
              <span>
                {
                  queue(deck.cards, { ...option, drill: key, shuffle: false, max: deck.cards.length }, now)
                    .length
                }{' '}
                张
              </span>
            </button>
          ))}
        </div>
        <div className="lys-switches" aria-label="练习方法">
          {(Object.entries(formats) as [Method, string][]).map(([key, label]) => (
            <button key={key} aria-pressed={option.method === key} onClick={() => patch({ method: key })}>
              {label}
            </button>
          ))}
        </div>
        <div className="lys-ai-head">
          <label className="field">
            标签
            <select
              value={option.tag}
              aria-label="练习标签"
              onChange={(e) => patch({ tag: e.target.value })}
            >
              <option value="">全部标签</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="field">
            每轮上限
            <select
              aria-label="每轮上限"
              value={option.max}
              onChange={(e) => patch({ max: Number(e.target.value) })}
            >
              {[5, 10, 20, 40, 80, 150].map((n) => (
                <option key={n} value={n}>
                  {n} 张
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row spread">
          随机顺序
          <Toggle value={option.shuffle} label="随机顺序" onChange={(v) => patch({ shuffle: v })} />
        </div>
        <div className="row spread">
          交换正反面
          <Toggle value={option.reverse} label="交换正反面" onChange={(v) => patch({ reverse: v })} />
        </div>
        <p className="footnote">
          {option.method === 'choose'
            ? '候选答案来自同一卡组。答案太长、同题多解或选项不足时会改用回忆翻面。'
            : option.method === 'type'
              ? '输入内容仅在本张卡片显示，不会保存或发送给模型。'
              : ''}
          只有点下自评才会保存进度。选项或默写结果仅供对照。
        </p>
        {!size && <p className="lys-notes">当前范围没有可以练习的卡片，可切到整组练习或更换标签。</p>}
      </div>
    </Modal>
  )
}

type History = { answers: Answer[]; prior?: { id: string; score: Score; log: Day[] }; redo?: boolean }
type Props = {
  deck: Deck
  round: Round
  save: (next: Deck) => Promise<void>
  close: () => void
  practice: (ids: string[]) => void
}
export default function Session({ deck, round, save, close, practice }: Props) {
  const [state, step] = useState<History>({ answers: round.answers || [], redo: !!round.answers?.length })
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [revealed, flip] = useState(false)
  const [peek, hint] = useState(false)
  const [given, type] = useState('')
  const [picked, select] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const index = state.answers.length
  const { ids, config } = round
  const card = deck.cards.find((c) => c.id === ids[index])
  const back = config.reverse
  const front = card && (back ? card.back : card.front)
  const answer = card && (back ? card.front : card.back)
  const options = useMemo(
    () => (card && config.method === 'choose' ? choices(deck.cards, card, back) : []),
    [card?.id, config.method, back],
  )
  const reset = () => {
    hint(false)
    flip(false)
    type('')
    fail('')
    select('')
    if (top.current) top.current.scrollTop = 0
  }
  const submit = async (grade?: Grade) => {
    if (busy || !card || (grade && !revealed)) return
    wait(true)
    fail('')
    try {
      const prior = grade ? { id: card.id, score: card.score, log: deck.log } : undefined
      const answers = [...state.answers, { id: card.id, grade }]
      const next = grade ? mark(deck, card.id, grade, Date.now()) : deck
      await save({ ...next, resume: answers.length < ids.length ? { ids, config, answers } : undefined })
      step({ answers, prior })
      reset()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const undo = async () => {
    if (!index || busy || state.redo) return
    wait(true)
    const prior = state.prior
    try {
      const answers = state.answers.slice(0, -1)
      await save({
        ...deck,
        log: prior?.log || deck.log,
        cards: prior
          ? deck.cards.map((c) => (c.id === prior.id ? { ...c, score: prior.score } : c))
          : deck.cards,
        resume: { ids, config, answers },
      })
      step({ answers, redo: true })
      reset()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const star = async () => {
    if (!card || busy) return
    wait(true)
    fail('')
    try {
      await save({
        ...deck,
        cards: deck.cards.map((c) => (c.id === card.id ? { ...c, pinned: !c.pinned } : c)),
      })
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const show = () => {
    flip(true)
    if (top.current) top.current.scrollTop = 0
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        busy ||
        !card ||
        document.querySelector('dialog[open]')
      )
        return
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (e.key === ' ' && !revealed) {
        e.preventDefault()
        show()
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        void submit(grades[Number(e.key) - 1])
      }
    }
    window.addEventListener('keydown', key)
    const back = (e: Event) => {
      if (ui().search || ui().activeDialog || ui().sidebar || document.querySelector('dialog[open]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!busy) close()
    }
    window.addEventListener('lingyuan:back', back, { capture: true })
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('lingyuan:back', back, { capture: true })
    }
  })
  const leave = (
    <button className="text-btn" disabled={busy} onClick={close}>
      <ArrowLeft size={16} />
      返回卡组
    </button>
  )
  const rewind = (
    <IconButton
      icon={Undo2}
      label="撤销上一次自评或跳过"
      disabled={busy || !index || state.redo}
      onClick={() => void undo()}
    />
  )
  if (!card || !answer) {
    const scored = state.answers.filter((a) => a.grade)
    const retry = state.answers
      .filter((a) => !a.grade || a.grade === 'again' || a.grade === 'hard')
      .map((a) => a.id)
    return (
      <section className="lys-finish">
        <div className="row spread">
          {leave}
          {rewind}
        </div>
        <div className="lys-round-end">
          <span>
            <Flag size={29} />
          </span>
          <h2>本轮已完成</h2>
          <p>
            已自评 {scored.length} 张 · 跳过 {state.answers.length - scored.length} 张
          </p>
          <div className="lys-counts">
            {grades.map((g) => (
              <div key={g} data-grade={g}>
                <b>{scored.filter((r) => r.grade === g).length}</b>
                <small>{gradeNames[g]}</small>
              </div>
            ))}
          </div>
          <div className="row wrap">
            {!!retry.length && (
              <button className="btn primary" disabled={busy} onClick={() => practice(retry)}>
                <RotateCcw size={16} />
                再练薄弱与跳过的 {retry.length} 张
              </button>
            )}
            <button className="btn" disabled={busy} onClick={close}>
              查看复习安排
            </button>
          </div>
          {errorCaption(issue)}
        </div>
      </section>
    )
  }
  const choice = !!options.length
  const typed = config.method === 'type'
  const compare = typed ? given : picked
  const answerSame = !!compare && readable(compare) === readable(answer)
  const method = choice || typed ? config.method : 'recall'
  return (
    <section className="lys-session" aria-label="学习卡片练习">
      <header>
        {leave}
        <span>{deck.title}</span>
        <b>
          {index + 1} / {ids.length}
        </b>
        {rewind}
      </header>
      <progress max={ids.length} value={index} aria-label="本轮进度" />
      <div className="lys-arena" ref={top}>
        <article className="lys-flip" key={card.id}>
          <div className="lys-question-top">
            <div>
              <BookOpenText size={16} />
              {back ? '反向 · ' : ''}
              {formats[method]}
              <small>{card.tags.join(' / ')}</small>
            </div>
            <IconButton
              icon={Star}
              label={card.pinned ? '取消卡片星标' : '卡片加星标'}
              active={card.pinned}
              disabled={busy}
              onClick={() => void star()}
            />
          </div>
          <h2>{front}</h2>
          {!revealed && (
            <>
              {card.hint &&
                !back &&
                (peek ? (
                  <p className="lys-hint">
                    <Lightbulb size={15} />
                    {card.hint}
                  </p>
                ) : (
                  <button className="text-btn" onClick={() => hint(true)}>
                    <Lightbulb size={15} />
                    给点提示
                  </button>
                ))}
              {typed && (
                <textarea
                  className="input"
                  rows={4}
                  aria-label="我的答案"
                  placeholder="写下你记得的内容，按 Ctrl + 回车对照"
                  value={given}
                  maxLength={3500}
                  onChange={(e) => type(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      show()
                    }
                  }}
                />
              )}
              {choice && (
                <div className="lys-choices">
                  {options.map((v, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        select(v)
                        show()
                      }}
                    >
                      <b>{'ABCD'[i]}</b>
                      <span>{v}</span>
                    </button>
                  ))}
                </div>
              )}
              {config.method === 'choose' && !choice && (
                <small>这张卡片没有合适的四个选项，请凭记忆回答。</small>
              )}
            </>
          )}
          {revealed && (
            <section className="lys-revealed" aria-live="polite">
              {compare.trim() && (
                <div className="lys-own">
                  <span>
                    {answerSame ? <Check size={16} /> : <X size={16} />}
                    {answerSame ? '与卡片文字一致' : typed ? '表述有差异，请对照原意' : '你选了其他答案'}
                  </span>
                  {!answerSame && <p>{compare}</p>}
                </div>
              )}
              <small>卡片答案</small>
              <p className="lys-answer">{answer}</p>
              <Evidence card={card} issue={fail} />
            </section>
          )}
        </article>
      </div>
      <footer>
        {errorCaption(issue)}
        {!revealed ? (
          <div className="lys-respond">
            <button className="btn" onClick={() => void submit()} disabled={busy}>
              <SkipForward size={15} />
              跳过
            </button>
            <button className="btn primary" onClick={show}>
              {typed ? '对照答案' : '显示答案'}
              <ArrowRight size={16} />
            </button>
            <small>空格显示答案 · 数字 1–4 自评</small>
          </div>
        ) : (
          <>
            <small className="row">
              <HistoryIcon size={14} />
              {busy ? '正在保存…' : '按实际回忆情况选择，下方是下次复习时间。'}
            </small>
            <div className="lys-grade">
              {grades.map((g, i) => {
                const days = interval(card.score, g)
                return (
                  <button
                    key={g}
                    data-grade={g}
                    disabled={busy}
                    aria-label={gradeNames[g]}
                    onClick={() => void submit(g)}
                  >
                    <b>
                      <kbd>{i + 1}</kbd>
                      {gradeNames[g]}
                    </b>
                    <span>{days ? days + ' 天后' : '10 分钟后'}</span>
                  </button>
                )
              })}
            </div>
          </>
        )}
      </footer>
    </section>
  )
}
function Evidence({ card, issue }: { card: Card; issue: (msg: string) => void }) {
  if (!card.source && !card.quote && !card.origin) return null
  return (
    <div className="lys-evidence">
      {card.quote && (
        <blockquote>
          <Quote size={15} />
          {card.quote}
        </blockquote>
      )}
      <div className="row spread wrap">
        <small>{card.source}</small>
        {card.origin && (
          <button
            className="text-btn"
            onClick={() => void trace(card.origin!).catch((e) => issue(safeError(e)))}
          >
            回看来源
            <ChevronRight size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
