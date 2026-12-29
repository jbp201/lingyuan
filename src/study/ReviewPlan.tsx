import { useState } from 'react'
import { ArrowRight, BookOpen, CalendarDays, MessageCircle, NotebookPen } from 'lucide-react'
import { go, newChat, openPlan, show, toast } from '../core/app'
import { dateKey, addDays } from '../planner/dates'
import { fresh, writeNote } from '../notes/library'
import { Modal, Toggle } from '../ui/primitives'
import { dayScore, due, grades, gradeNames, missed, total } from './core'
import type { Card, Deck, Drill } from './types'

export default function ReviewPlan({
  deck,
  close,
  begin,
}: {
  deck: Deck
  close: () => void
  begin: (type: Drill) => void
}) {
  const [now] = useState(Date.now)
  const today = dateKey(new Date(now))
  const [include, allow] = useState(false)
  const [labels, details] = useState(false)
  const [day, pick] = useState(today)
  const [chosen, select] = useState<string[]>(() =>
    deck.cards
      .filter((c) => !c.paused && missed(c))
      .slice(0, 12)
      .map((c) => c.id),
  )
  const active = deck.cards.filter((c) => !c.paused)
  const weak = active.filter(missed)
  const items = weak.filter((c) => chosen.includes(c.id))
  const selected = items
    .map((card, i) =>
      [
        i + 1 + '. ' + card.front,
        include ? '我的参考答案　' + card.back : '',
        labels && card.source ? '来源　' + card.source : '',
        labels && card.quote ? '原句　' + card.quote : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
  const valid = !!items.length && selected.length <= 30000
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const counts = dayScore(today)
  for (const row of deck.log) {
    if (week.includes(row.day)) for (const key of grades) counts[key] += row[key]
  }
  const next = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const upcoming = next.map(
    (date) => active.filter((c) => c.score.due && dateKey(new Date(c.score.due)) === date).length,
  )
  const pending = active.filter((c) => !c.score.due).length
  const older = active.filter((c) => c.score.due && dateKey(new Date(c.score.due)) < today).length
  const dayCount = upcoming[next.indexOf(day)]
  const plan = () => {
    close()
    openPlan({
      studyDeck: deck.id,
      date: day,
      title: '复习 · ' + deck.title,
      text: [
        '打开「' + deck.title + '」，先复习到期卡片，再处理未掌握的问题。',
        day +
          ' 当前排期 ' +
          dayCount +
          ' 张。' +
          (day === today ? '此外逾期 ' + older + ' 张，新卡 ' + pending + ' 张。' : ''),
        '数量来自创建时的卡组，实际以打开时的复习安排为准。',
      ].join('\n'),
    })
  }
  const report = [
    '# ' + deck.title + ' · 复习小结',
    week[0] + ' 至 ' + today + '，共自评 ' + total(counts) + ' 次。',
    grades.map((g) => gradeNames[g] + ' ' + counts[g] + ' 次').join('，') + '。',
    '当前有 ' +
      active.filter((c) => due(c, now)).length +
      ' 张可练习，' +
      weak.length +
      ' 张上次选择了没记住或有点难。',
    '## 选中的问题',
    selected,
    '## 下次复核',
    '- [ ] 回答时先合上资料',
    '- [ ] 对照原文修正自己的解释',
    '- [ ] 用一个新例子检验理解',
  ].join('\n\n')
  const note = () => {
    const item = writeNote(
      { ...fresh(undefined, deck.title + ' · 复习小结', report), tags: ['学习卡片', '复习'] },
      undefined,
      false,
    )
    close()
    toast('已保存为本机复习笔记。')
    go('library', { noteId: item.id })
  }
  const question = () => {
    close()
    newChat(
      '请陪我逐题复习。每轮只问我一个问题，等我回答后给出反馈。遇到有疑问的事实请提醒我核对原始材料。下文仅作练习材料。\n\n' +
        selected,
      { skillId: 'tutor', mode: 'chat' },
    )
    show({ localOnly: true })
  }
  const [limit, more] = useState(24)
  const change = (c: Card) => {
    select(chosen.includes(c.id) ? chosen.filter((id) => id !== c.id) : [...chosen, c.id])
  }
  return (
    <Modal
      title="复习安排"
      extra="ly-learn-modal"
      hint={deck.title}
      close={close}
      wide
      foot={
        <>
          <button className="btn" onClick={close}>
            关闭
          </button>
          {!!weak.length && (
            <button
              className="btn primary"
              onClick={() => {
                close()
                begin('mistakes')
              }}
            >
              重练薄弱题
              <ArrowRight size={15} />
            </button>
          )}
        </>
      }
    >
      <div className="form-stack">
        <h3 className="lys-plan-title">近 7 天自评 · {total(counts)} 次</h3>
        <div className="lys-counts">
          {grades.map((g) => (
            <div key={g} data-grade={g}>
              <b>{counts[g]}</b>
              <small>{gradeNames[g]}</small>
            </div>
          ))}
        </div>
        <p className="footnote">
          按整组自评次数统计，多次练习同一张卡会分别计数。这里记录的是你的感受，无法判断考试分数。
        </p>
        <h3 className="lys-plan-title">未来一周到期的卡片</h3>
        <div className="lys-next-days">
          {next.map((date, i) => (
            <button
              key={date}
              aria-pressed={day === date}
              aria-label={date + ' 到期 ' + upcoming[i] + ' 张'}
              onClick={() => pick(date)}
            >
              <small>{i ? date.slice(5).replace('-', '/') : '今天'}</small>
              <b>{upcoming[i]}</b>
            </button>
          ))}
        </div>
        <p className="footnote">
          另有 {pending} 张新卡、{older}{' '}
          张早于今天到期。暂停卡片不参与。选择日期可以拟一条日程，数量随练习变化。
        </p>
        <div className="row spread wrap">
          <b>
            {day} · {dayCount} 张
          </b>
          <button className="btn sm" onClick={plan}>
            <CalendarDays size={15} />
            拟复习日程
          </button>
        </div>
        <h3 className="lys-plan-title">薄弱问题 · {weak.length} 张</h3>
        {weak.length ? (
          <div className="lys-weak">
            {weak.slice(0, limit).map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={() => change(c)} />
                <span>{c.front}</span>
              </label>
            ))}
            {weak.length > limit && (
              <button className="text-btn" onClick={() => more((n) => n + 40)}>
                查看更多
              </button>
            )}
          </div>
        ) : (
          <div className="lys-notes">
            还没有自评为「没记住」或「有点难」的卡片。
            <button
              className="text-btn"
              onClick={() => {
                close()
                begin('browse')
              }}
            >
              <BookOpen size={14} />
              练习整组
            </button>
          </div>
        )}
        {!!weak.length && (
          <>
            <div className="row spread">
              带上卡片答案
              <Toggle label="带上卡片答案" value={include} onChange={allow} />
            </div>
            <div className="row spread">
              带上来源和原句
              <Toggle label="带上来源和原句" value={labels} onChange={details} />
            </div>
            <details className="lys-notes">
              <summary>查看实际选材 · {items.length} 张</summary>
              <p className="lys-excerpt">{selected || '还没有选择问题。'}</p>
            </details>
            <p className="footnote">
              复习笔记包含所选内容、本组名称和自评统计。提问只附所选内容与练习要求，打开仅本机草稿，点击发送后才交给模型并计费。
              {selected.length > 30000 ? '当前选材超过 30,000 字符，请减少范围。' : ''}
            </p>
            <div className="row wrap">
              <button className="btn sm" onClick={note} disabled={!valid}>
                <NotebookPen size={15} />
                保存复习笔记
              </button>
              <button className="btn sm" onClick={question} disabled={!valid}>
                <MessageCircle size={15} />
                起草练习对话
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
