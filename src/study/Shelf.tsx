import { useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  ChevronRight,
  FileInput,
  Layers,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react'
import { daily, dueCount, total } from './core'
import { when } from '../core/app'
import type { Index } from './types'

function Leaves() {
  return (
    <svg viewBox="0 0 244 160" aria-hidden className="lys-illustration">
      <g transform="translate(17 18) rotate(-13 90 55)">
        <rect x="6" y="12" width="154" height="103" rx="14" fill="#5eaf98" />
        <path d="M16 37h53M16 44h90" stroke="#c4efe2" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g transform="translate(34 11) rotate(4 90 60)">
        <rect
          x="8"
          y="10"
          width="161"
          height="108"
          rx="13"
          fill="#cec7fc"
          stroke="#8f83db"
          strokeWidth="1.5"
        />
      </g>
      <g transform="translate(66 28) rotate(12 81 52)">
        <rect width="154" height="105" rx="13" fill="white" stroke="#aaa7cc" strokeWidth="1.4" />
        <g fill="#b6b5c8">
          <rect x="17" y="17" width="39" height="6" rx="3" />
          <rect x="17" y="36" width="89" height="3" rx="1.5" />
          <rect x="17" y="44" width="56" height="3" rx="1.5" />
        </g>
        <rect x="17" y="63" width="115" height="24" rx="6" fill="#eeecfc" />
        <path
          d="M31 75l5 4 7-8"
          stroke="#5149d7"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path d="M53 75h54" stroke="#8d84dd" strokeWidth="4" strokeLinecap="round" />
        <path d="M113 0v26l10-6 10 6V0" fill="#ff9b75" />
      </g>
      <path
        d="M24 5q2 14 15 16-13 2-15 16-2-14-15-16Q22 19 24 5M207 6q1 8 9 10-8 1-9 10-2-9-10-10 8-2 10-10"
        fill="#eea245"
      />
    </svg>
  )
}
type Props = {
  books: Index[]
  now: number
  select: (id: string) => void
  add: () => void
  demo: () => void
  from: () => void
  take?: () => void
}
export default function Library({ books, now, select, add, demo, from, take }: Props) {
  const [term, search] = useState('')
  const entries = useMemo(() => daily(books, now), [books, now])
  const high = Math.max(1, ...entries.map(total))
  const week = entries.reduce((sum, row) => sum + total(row), 0)
  const shown = books.filter((b) => b.title.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()))
  const ready = books.reduce((n, b) => n + dueCount(b, now), 0)
  const most = books.find((b) => dueCount(b, now) > 0)
  const count = books.reduce((n, b) => n + b.ids.length, 0)
  return (
    <div className="lys-content lys-library">
      <header className="lys-top">
        <div>
          <h1>学习卡片</h1>
          <p>
            {books.length
              ? books.length + ' 个卡组 · ' + count.toLocaleString() + ' 张卡片'
              : '把读过的材料变成可以反复练习的问题'}
          </p>
        </div>
        <div className="row wrap">
          {take && (
            <button className="btn" onClick={take}>
              <FileInput size={16} />
              导入
            </button>
          )}
          <button className="btn primary" onClick={add}>
            <Plus size={16} />
            新建卡组
          </button>
        </div>
      </header>
      <section className="lys-cover">
        <div className="lys-cover-main">
          <div>
            <span>
              <BookOpenCheck size={16} />
              本机学习
            </span>
            <h2>
              {count ? (
                ready ? (
                  <>
                    <strong>{ready.toLocaleString()}</strong> 张待练习
                  </>
                ) : (
                  '当前练习已完成'
                )
              ) : (
                '先想，再看答案'
              )}
            </h2>
            <p>
              {count
                ? most
                  ? '包含到期卡片和还没练过的新卡。先从「' + most.title + '」开始。'
                  : '可以重练薄弱题，或加入今天的新材料。'
                : '从课堂笔记和论文做选词填空，答题后回看原句。'}
            </p>
            <div className="row wrap">
              {most ? (
                <button className="btn primary" onClick={() => select(most.id)}>
                  打开待练卡组
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button className="btn primary" onClick={from}>
                  <Sparkles size={16} />
                  从材料制卡
                </button>
              )}
              {!count && (
                <button className="text-btn" onClick={demo}>
                  试试研究方法小测
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
          <Leaves />
        </div>
        {count > 0 && (
          <aside>
            <div className="row spread">
              <b>近 7 天</b>
              <small>共自评 {week} 次</small>
            </div>
            <div
              className="lys-bars"
              role="img"
              aria-label={entries.map((item) => item.day + ' 自评 ' + total(item) + ' 次').join('，')}
            >
              {entries.map((item) => (
                <div key={item.day} title={item.day + ' · ' + total(item) + ' 次'}>
                  <span>{total(item) || ''}</span>
                  <i style={{ height: Math.max(3, (total(item) * 54) / high) }} />
                  <small>{+item.day.slice(-2)}日</small>
                </div>
              ))}
            </div>
          </aside>
        )}
      </section>
      {!count && (
        <div className="lys-steps">
          <article>
            <b>01</b>
            <h3>选一段材料</h3>
            <p>在本机选取笔记、作品、文字稿或一条回复。</p>
          </article>
          <article>
            <b>02</b>
            <h3>留一个问题</h3>
            <p>自己划出关键词，或只发选段给模型建议问题。</p>
          </article>
          <article>
            <b>03</b>
            <h3>用自己的话回答</h3>
            <p>对照原文后自评。没有记住的卡片会更早回来。</p>
          </article>
        </div>
      )}
      {!!books.length && (
        <>
          <div className="lys-list-head">
            <h2>我的卡组</h2>
            {books.length > 3 && (
              <div className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  placeholder="查找卡组"
                  aria-label="查找卡组"
                  value={term}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
            )}
            {count > 0 && (
              <button className="text-btn" onClick={from}>
                <Plus size={15} />
                从材料制卡
              </button>
            )}
          </div>
          <div className="lys-shelf">
            {shown.map((book, i) => {
              const all = book.available
              const waiting = dueCount(book, now)
              return (
                <button className="lys-deck" data-hue={i % 4} key={book.id} onClick={() => select(book.id)}>
                  <span className="lys-stack">
                    <Layers size={21} />
                  </span>
                  <span className="lys-summary">
                    <b>{book.title}</b>
                    <small>
                      {book.ids.length} 张 · {book.fresh} 张新卡 · {when(book.updated)}
                    </small>
                    {!!all && (
                      <span className="lys-track">
                        <i style={{ width: (1 - waiting / all) * 100 + '%' }} />
                      </span>
                    )}
                  </span>
                  <span className="lys-wait">
                    {waiting ? '待练 ' + waiting : all ? '已完成' : book.ids.length ? '暂停' : '空卡组'}
                  </span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
          </div>
          {!shown.length && <p className="footnote">没有同名卡组。</p>}
          {count > 0 && !books.some((b) => b.title === '开题前的研究方法小测') && (
            <button className="text-btn" onClick={demo}>
              试试研究方法小测
              <ArrowRight size={14} />
            </button>
          )}
        </>
      )}
    </div>
  )
}
