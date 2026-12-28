import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react'
import type { Deck, Rehearsal } from '../model'
import { Button, Dialog, useStudio } from '../shared'
import { delimited } from '../sheets/delimited'
import { slideLayout } from './layout'

export function Canvas({ deck, page }: { deck: Deck; page: number }) {
  const slide = deck.slides[page]
  const parts = slideLayout(slide, deck.theme, page + 1, deck.slides.length)
  return (
    <svg
      role="img"
      aria-label={slide.title || '空白页'}
      className="lyx-slide"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
    >
      {parts.map((piece, i) => {
        const { x, y, w, h, color, shape } = piece
        if (shape === 'ellipse')
          return <ellipse key={i} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={color} />
        if (shape === 'image')
          return (
            <image
              key={i}
              href={piece.value}
              x={x}
              y={y}
              width={w}
              height={h}
              preserveAspectRatio="xMidYMid meet"
            />
          )
        if (shape === 'rect') return <rect key={i} x={x} y={y} width={w} height={h} fill={color} />
        return (
          <foreignObject key={i} x={x} y={y} width={w} height={h}>
            <div
              className="lyx-slide-text"
              style={{ color, fontSize: piece.size, fontWeight: piece.bold ? 700 : 400 }}
            >
              {piece.value}
            </div>
          </foreignObject>
        )
      })}
    </svg>
  )
}

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return [Math.floor(whole / 60), whole % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

function init(deck: Deck, start: number) {
  return {
    page: start,
    running: true,
    last: performance.now(),
    pages: deck.slides.map((slide, i) => ({ title: slide.title, ms: 0, visits: i === start ? 1 : 0 })),
  }
}

export function Presenter({
  deck,
  goalSeconds,
  finish,
}: {
  deck: Deck
  goalSeconds: number
  finish: (record?: Rehearsal) => void
}) {
  const rehearsal = goalSeconds > 0
  const first = rehearsal ? 0 : deck.active
  const ref = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(first)
  const [notes, setNotes] = useState(false)
  const [running, setRunning] = useState(true)
  const [times, setTimes] = useState({ now: 0, total: 0 })
  const state = useRef(init(deck, first))
  const touch = useRef(0)
  const last = deck.slides.length - 1
  const settle = useCallback(() => {
    const s = state.current
    const now = performance.now()
    if (s.running) s.pages[s.page].ms += Math.max(0, now - s.last)
    s.last = now
    return { now: s.pages[s.page].ms, total: s.pages.reduce((n, p) => n + p.ms, 0) }
  }, [])
  const pause = useCallback(
    (go: boolean) => {
      setTimes(settle())
      state.current.running = go
      setRunning(go)
    },
    [settle],
  )
  const leave = useRef(finish)
  leave.current = finish
  const finishNow = useCallback(() => {
    const { total } = settle()
    const s = state.current
    s.running = false
    leave.current(
      rehearsal && total > 250
        ? {
            at: Date.now(),
            goalSeconds,
            totalMs: Math.round(total),
            pages: s.pages.map((p) => ({ ...p, ms: Math.round(p.ms) })),
          }
        : undefined,
    )
  }, [settle, goalSeconds, rehearsal])

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const back = (e: Event) => {
      if (!e.defaultPrevented) {
        e.preventDefault()
        finishNow()
      }
    }
    const onHidden = () => {
      if (document.hidden) pause(false)
    }
    window.addEventListener('lingyuan:back', back)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('lingyuan:back', back)
      document.removeEventListener('visibilitychange', onHidden)
      dialog.close()
    }
  }, [finishNow, pause])
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setTimes(settle()), 400)
    return () => window.clearInterval(timer)
  }, [running, settle])

  function jump(target: number) {
    if (target < 0 || target > last || target === page) return
    const s = state.current
    settle()
    s.page = target
    s.pages[target].visits++
    setPage(target)
    setTimes(settle())
  }
  const reset = () => {
    state.current = init(deck, page)
    setTimes({ total: 0, now: 0 })
    setRunning(true)
  }
  const remaining = goalSeconds - times.total / 1000
  const over = rehearsal && remaining < 0
  return (
    <dialog
      className="lyx-present"
      data-lyx-presenting=""
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        finishNow()
      }}
      onKeyDown={(e) => {
        if (['ArrowRight', 'PageDown'].includes(e.key)) {
          e.preventDefault()
          jump(page + 1)
        } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
          e.preventDefault()
          jump(page - 1)
        } else if (e.key === 'Home') jump(0)
        else if (e.key === 'End') jump(last)
        else if (e.key.toLowerCase() === 'n') setNotes(!notes)
        else if (e.key.toLowerCase() === 'p') pause(!running)
      }}
    >
      <div className="lyx-present-inner">
        {rehearsal && (
          <div className="lyx-timing-header" data-over={over}>
            <span>
              {!running ? '已暂停' : over ? '已超时' : '剩余'}　
              <strong>{clock(Math.ceil(Math.abs(remaining)))}</strong>
            </span>
            <div>
              <i style={{ width: Math.min(100, times.total / goalSeconds / 10) + '%' }} />
            </div>
            <span>本页 {clock(times.now / 1000)}</span>
          </div>
        )}
        <div
          className="lyx-present-stage"
          onTouchStart={(e) => {
            touch.current = e.touches[0].clientX
          }}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - touch.current
            if (Math.abs(dx) > 45) jump(page + (dx > 0 ? -1 : 1))
          }}
        >
          <button type="button" onClick={() => jump(page + 1)} aria-label="下一页">
            <Canvas key={page} deck={deck} page={page} />
          </button>
        </div>
        {notes && (
          <div className="lyx-lectern">
            {deck.slides[page].notes || '此页没有演讲备注'}
            {page < last && <small>下一页　{deck.slides[page + 1].title}</small>}
          </div>
        )}
        <div className="lyx-present-bottom">
          <div className="lyx-inline">
            <Button
              label={running ? '暂停计时' : '继续计时'}
              icon={running ? Pause : Play}
              onClick={() => pause(!running)}
            />
            <strong>{clock(times.total / 1000)}</strong>
            <Button label="重置计时" icon={RotateCcw} onClick={reset} />
          </div>
          <div className="lyx-inline">
            <Button label="上一页" icon={ChevronLeft} disabled={!page} onClick={() => jump(page - 1)} />
            {page + 1} / {last + 1}
            <Button
              label="下一页"
              icon={ChevronRight}
              disabled={page === last}
              onClick={() => jump(page + 1)}
            />
          </div>
          <div className="lyx-inline">
            <Button
              label="显示演讲备注"
              icon={FileText}
              aria-pressed={notes}
              onClick={() => setNotes(!notes)}
            />
            <Button label={rehearsal ? '结束并记录' : '退出放映'} icon={X} onClick={finishNow} />
          </div>
        </div>
      </div>
    </dialog>
  )
}

export function RehearsalDialog({
  deck,
  goal,
  begin,
  close,
}: {
  deck: Deck
  goal: number
  begin: (seconds: number) => void
  close: () => void
}) {
  const { save, run } = useStudio()
  const [minutes, setMinutes] = useState(String(goal / 60))
  const [index, setIndex] = useState(0)
  const history = deck.rehearsals ?? []
  const active = history[index]
  const limit = Number(minutes)
  const valid = Number.isFinite(limit) && limit > 0 && limit <= 180
  const exportLog = () => {
    const rows = [['日期', '目标时长（秒）', '总时长（秒）', '页码', '标题', '本页时长（秒）', '展示次数']]
    for (const session of history) {
      session.pages.forEach((page, i) =>
        rows.push([
          new Date(session.at).toLocaleString('zh-CN'),
          String(session.goalSeconds),
          (session.totalMs / 1000).toFixed(1),
          String(i + 1),
          page.title,
          (page.ms / 1000).toFixed(1),
          String(page.visits),
        ]),
      )
    }
    close()
    run('整理演练记录', () => save('演练记录', 'csv', '\uFEFF' + delimited(rows, ',', true)))
  }
  return (
    <Dialog
      title="限时演练"
      wide
      onClose={close}
      footer={
        <>
          {!!history.length && (
            <Button icon={Download} onClick={exportLog}>
              导出全部记录
            </Button>
          )}
          <Button
            tone="primary"
            icon={Play}
            disabled={!valid}
            onClick={() => begin(Math.max(1, Math.round(limit * 60)))}
          >
            从首页开始
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-wrap">
          <Timer size={19} />
          <label className="lyx-inline">
            目标分钟数
            <input
              type="number"
              min={0.1}
              max={180}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          {[5, 8, 10, 15, 20].map((n) => (
            <Button key={n} tone={limit === n ? 'soft' : 'outline'} onClick={() => setMinutes(String(n))}>
              {n} 分
            </Button>
          ))}
        </div>
        <p className="lyx-muted">
          共 {deck.slides.length} 页
          {valid ? '，每页平均 ' + Math.round((limit * 60) / deck.slides.length) + ' 秒。' : ''}
          左右滑动翻页，P 暂停，N 切换备注。演练结束自动保留最近 15 次记录。
        </p>
        {active && (
          <>
            <label className="lyx-field">
              演练历史
              <select value={index} onChange={(e) => setIndex(+e.target.value)}>
                {history.map((record, i) => (
                  <option key={record.at} value={i}>
                    {new Date(record.at).toLocaleString('zh-CN')} · {clock(record.totalMs / 1000)}
                  </option>
                ))}
              </select>
            </label>
            <div className="lyx-notice">
              展示 {active.pages.filter((p) => p.visits).length} / {active.pages.length} 页　用时{' '}
              {clock(active.totalMs / 1000)}
              {'　'}
              {active.totalMs > active.goalSeconds * 1000 ? '超出' : '剩余'}{' '}
              {clock(Math.ceil(Math.abs(active.goalSeconds - active.totalMs / 1000)))}
            </div>
            <div className="lyx-timing-pages">
              {active.pages.map((p, i) => (
                <div key={i}>
                  <span>{i + 1}</span>
                  <span className="lyx-truncate">{p.title || '无标题'}</span>
                  <i>
                    <em
                      style={{ width: Math.min(100, (p.ms / Math.max(1, active.totalMs)) * 100) + '%' }}
                    />
                  </i>
                  <strong>{p.visits ? clock(p.ms / 1000) : '未展示'}</strong>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
