import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  ChevronDown,
  Ellipsis,
  FileDown,
  FileInput,
  Layers,
  ListRestart,
  Pause,
  PenLine,
  Play,
  Plus,
  Quote,
  Search,
  Settings2,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react'
import { safeError, short } from '../core/app'
import { Confirm, IconButton, Modal, errorCaption } from '../ui/primitives'
import type { Card, Deck, Drill } from './types'
import { due, dueLabel, emptyScore, gradeNames, missed, readable } from './core'
import { trace } from './sources'
import ReviewPlan from './ReviewPlan'
type Scope = 'all' | 'due' | 'mistakes' | 'stars' | 'paused'
const scopes: Record<Scope, string> = {
  all: '全部',
  due: '待练习',
  mistakes: '薄弱',
  stars: '星标',
  paused: '已暂停',
}
type Props = {
  deck: Deck
  now: number
  save: (next: Deck) => Promise<void>
  back: () => void
  add: (card?: Card) => void
  make: () => void
  take?: () => void
  give?: (list: Card[]) => void
  rename: () => void
  drop: () => void
  begin: (drill: Drill, tag: string, setup?: boolean) => void
  resume: () => void
}
export default function DeckView({
  deck,
  now,
  save,
  back,
  add,
  make,
  take,
  give,
  rename,
  drop,
  begin,
  resume,
}: Props) {
  const [query, search] = useState('')
  const [tag, select] = useState('')
  const [view, filter] = useState<Scope>('all')
  const [limit, more] = useState(36)
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [expanded, show] = useState<string>()
  const [dialog, open] = useState<'choices' | 'card' | 'remove' | 'clear' | 'report'>()
  const [current, act] = useState<Card>()
  const all = deck.cards
  const tags = useMemo(() => [...new Set(all.flatMap((c) => c.tags))], [all])
  const group = tags.includes(tag) ? tag : ''
  const { active, groups } = useMemo(() => {
    const visible = group ? all.filter((c) => c.tags.includes(group)) : all
    const active = visible.filter((c) => !c.paused)
    return {
      active,
      groups: {
        all: visible,
        due: visible.filter((c) => due(c, now)),
        mistakes: active.filter(missed),
        stars: visible.filter((c) => c.pinned),
        paused: visible.filter((c) => c.paused),
      },
    }
  }, [all, now, group])
  const term = readable(query)
  const rows = useMemo(
    () =>
      groups[view].filter(
        (c) =>
          !term ||
          [c.front, c.back, c.quote, c.source, ...c.tags].some((v) => v && readable(v).includes(term)),
      ),
    [groups, view, term],
  )
  const counts = groups.due.length
  const category: Drill =
    view === 'stars' && groups.stars.some((c) => !c.paused)
      ? 'stars'
      : view === 'mistakes' && groups.mistakes.length
        ? 'mistakes'
        : counts
          ? 'due'
          : 'browse'
  const pct = active.length ? Math.round((1 - counts / active.length) * 100) : 0
  const hide = () => {
    open(undefined)
    act(undefined)
    fail('')
  }
  const trigger = (doIt: () => void) => {
    hide()
    doIt()
  }
  const change = async (target: Card, part?: Partial<Card>) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const cards = part
        ? all.map((c) => (c.id === target.id ? { ...c, ...part } : c))
        : all.filter((c) => c.id !== target.id)
      await save({ ...deck, cards })
      hide()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const go = async (card: Card) => {
    if (!card.origin) return
    try {
      await trace(card.origin)
    } catch (e) {
      fail(safeError(e))
    }
  }
  const ask = (target: Card) => {
    act(target)
    open('card')
  }
  return (
    <div className="lys-content lys-browse">
      <div className="lys-nav">
        <button className="text-btn" onClick={back} disabled={busy}>
          <ArrowLeft size={15} />
          我的卡组
        </button>
        <div className="row wrap">
          {!!all.length && (
            <button className="btn sm" onClick={() => open('report')}>
              复习安排
            </button>
          )}
          {give && (
            <button className="btn sm" disabled={!rows.length} onClick={() => give(rows)}>
              <FileDown size={15} />
              导出
            </button>
          )}
          <IconButton label="卡组操作" icon={Ellipsis} onClick={() => open('choices')} />
        </div>
      </div>
      <header className="lys-deck-head">
        <span className="lys-stack">
          <Layers size={24} />
        </span>
        <div>
          <h1>{deck.title}</h1>
          <p>
            {group ? '标签「' + group + '」 · ' : ''}
            {groups.all.length} 张 · {counts} 张待练 · {groups.paused.length} 张暂停
          </p>
        </div>
        <div className="row">
          <button className="btn primary" disabled={!active.length} onClick={() => begin(category, group)}>
            {category === 'stars'
              ? '练习星标'
              : category === 'mistakes'
                ? '重练薄弱'
                : counts
                  ? '开始练习'
                  : '再练一轮'}
            <ArrowRight size={16} />
          </button>
          <IconButton
            icon={Settings2}
            label="设置练习范围和方式"
            disabled={!active.length}
            onClick={() => begin(category, group, true)}
          />
        </div>
      </header>
      <div className="lys-progress-row">
        <span className="lys-track">
          <i style={{ width: pct + '%' }} />
        </span>
        <small>
          已排期 {active.length - counts} / {active.length}
        </small>
      </div>
      {deck.resume && (
        <div className="lys-resume">
          <div>
            <b>
              第 {(deck.resume.answers?.length || 0) + 1} / {deck.resume.ids.length} 张
            </b>
            <small>已记住上次顺序。下一轮第一次自评或跳过会更新这个位置。</small>
          </div>
          <button className="btn sm" onClick={resume}>
            <Play size={14} />
            继续练习
          </button>
        </div>
      )}
      <div className="lys-deck-tools">
        <h2>卡片</h2>
        <button className="btn sm" onClick={make}>
          <Sparkles size={15} />
          从材料制卡
        </button>
        <button className="btn sm" onClick={() => add()}>
          <Plus size={15} />
          手写卡片
        </button>
      </div>
      {!!all.length && (
        <>
          <div className="lys-deck-filters">
            <div className="search-box">
              <Search size={15} />
              <input
                type="search"
                aria-label="查找卡片"
                placeholder="查找问题、答案、标签或原句"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  more(36)
                }}
              />
            </div>
            {!!tags.length && (
              <select
                className="input"
                aria-label="按标签筛选"
                value={group}
                onChange={(e) => {
                  select(e.target.value)
                  more(36)
                }}
              >
                <option value="">全部标签</option>
                {tags.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            )}
          </div>
          <div className="lys-switches" aria-label="按练习状态筛选">
            {(Object.keys(scopes) as Scope[]).map((k) => (
              <button
                key={k}
                aria-pressed={view === k}
                onClick={() => {
                  filter(k)
                  more(36)
                }}
              >
                {scopes[k]} <span>{groups[k].length}</span>
              </button>
            ))}
          </div>
          {!!query.trim() && <small>搜索只筛选卡片列表和导出内容，练习按标签与设置的范围进行。</small>}
        </>
      )}
      {errorCaption(issue)}
      <div className="lys-card-list">
        {rows.slice(0, limit).map((c, i) => {
          const on = expanded === c.id
          return (
            <article className="lys-line" key={c.id} data-open={on}>
              <header>
                <button className="lys-open" aria-expanded={on} onClick={() => show(on ? undefined : c.id)}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <span>
                    <b>{on ? c.front : short(c.front, 138)}</b>
                    <small>
                      <CalendarClock size={13} />
                      {dueLabel(c, now)}
                      {c.score.last ? ' · 上次' + gradeNames[c.score.last] : ''}
                      {c.tags.length ? ' · ' + c.tags.join(' / ') : ''}
                    </small>
                  </span>
                  <ChevronDown size={16} />
                </button>
                <IconButton
                  icon={Star}
                  active={!!c.pinned}
                  size={16}
                  label={(c.pinned ? '取消星标 ' : '加星标 ') + (i + 1)}
                  onClick={() => void change(c, { pinned: !c.pinned })}
                  disabled={busy}
                />
                <IconButton icon={Ellipsis} label={'第 ' + (i + 1) + ' 张操作'} onClick={() => ask(c)} />
              </header>
              {on && (
                <div className="lys-line-details">
                  <p>{c.back}</p>
                  {c.hint && <small>提示　{c.hint}</small>}
                  {c.quote && (
                    <blockquote>
                      <Quote size={14} />
                      {c.quote}
                    </blockquote>
                  )}
                  {c.source && <small>{c.source}</small>}
                  <div className="row wrap">
                    <span>
                      累计 {c.score.attempts} 次 · 没记住 {c.score.misses} 次
                    </span>
                    {c.origin && (
                      <button className="text-btn" onClick={() => void go(c)}>
                        <BookOpen size={14} />
                        回看来源
                      </button>
                    )}
                    <button className="text-btn" onClick={() => add(c)}>
                      <PenLine size={14} />
                      编辑卡片
                    </button>
                  </div>
                </div>
              )}
            </article>
          )
        })}
        {!rows.length && (
          <div className="lys-empty">
            <BookOpen size={26} />
            <b>{all.length ? '没有符合条件的卡片' : '准备第一张卡片'}</b>
            <p>{all.length ? '可以切换筛选条件，或查看整组。' : '从笔记选一个关键词，试做一张填空卡。'}</p>
            <button
              className="text-btn"
              onClick={
                all.length
                  ? () => {
                      filter('all')
                      select('')
                      search('')
                    }
                  : make
              }
            >
              {all.length ? '显示整组' : '从材料制卡'}
              <ArrowRight size={15} />
            </button>
          </div>
        )}
        {rows.length > limit && (
          <button className="btn sm" onClick={() => more(limit + 48)}>
            再显示一组
          </button>
        )}
      </div>
      {dialog === 'report' && <ReviewPlan deck={deck} close={hide} begin={(type) => begin(type, '')} />}
      {dialog === 'choices' && (
        <Modal title="卡组操作" hint={deck.title} extra="ly-learn-modal" small close={hide}>
          <div className="lys-menu">
            <button onClick={() => trigger(rename)}>
              <PenLine size={16} />
              重命名卡组
            </button>
            {give && (
              <button disabled={!all.length} onClick={() => trigger(() => give(all))}>
                <FileDown size={16} />
                导出整个卡组
              </button>
            )}
            {take && (
              <button onClick={() => trigger(take)}>
                <FileInput size={16} />
                从文件导入新卡组
              </button>
            )}
            <button className="danger" onClick={() => trigger(drop)}>
              <Trash2 size={16} />
              删除卡组
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'card' && current && (
        <Modal title="卡片操作" hint={short(current.front, 100)} extra="ly-learn-modal" small close={hide}>
          <div className="lys-menu">
            <button onClick={() => trigger(() => add(current))}>
              <PenLine size={16} />
              编辑卡片
            </button>
            <button disabled={busy} onClick={() => void change(current, { paused: !current.paused })}>
              {current.paused ? <Play size={16} /> : <Pause size={16} />}
              {current.paused ? '恢复练习' : '暂停练习这张卡'}
            </button>
            <button disabled={busy || !current.score.attempts} onClick={() => open('clear')}>
              <ListRestart size={16} />
              重置复习安排
            </button>
            {give && (
              <button onClick={() => trigger(() => give([current]))}>
                <FileDown size={16} />
                单独导出
              </button>
            )}
            <button className="danger" onClick={() => open('remove')}>
              <Trash2 size={16} />
              删除卡片
            </button>
          </div>
          {errorCaption(issue)}
        </Modal>
      )}
      {dialog === 'remove' && current && (
        <Confirm
          title="删除这张卡片？"
          action="删除卡片"
          danger
          close={hide}
          confirm={() => change(current)}
        >
          将移除这张卡片的正文、来源和复习安排。本组每日自评次数保留，原材料不受影响。
        </Confirm>
      )}
      {dialog === 'clear' && current && (
        <Confirm
          title="重新练习这张卡？"
          action="重置为新卡"
          close={hide}
          confirm={() => change(current, { score: emptyScore(), paused: false })}
        >
          卡片内容和本组每日统计保留，当前进度清零，下次练习当作新卡。
        </Confirm>
      )}
    </div>
  )
}
