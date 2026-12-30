import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Monitor,
  Minimize,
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

import { Canvas } from './Canvas'
import { useSlideHost } from '../../slide-remote/Host'
import { slideLayout } from './layout'
import { revealCount } from './typography'
export { Canvas } from './Canvas'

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
  const [projection, project] = useState(false)
  const [black, blank] = useState(false)
  const [step, reveal] = useState(1)
  const counts = useMemo(
    () =>
      deck.slides.map((item, i) =>
        item.build ? revealCount(item, slideLayout(item, deck.theme, i + 1, deck.slides.length)) : 1,
      ),
    [deck],
  )
  const steps = counts[page]
  const [overview, showOverview] = useState(false)
  const hidden = projection || black
  const latest = useRef({ projection, black, overview })
  latest.current = { projection, black, overview }
  const blockUntil = useRef(0)
  const exitStage = () => {
    if (latest.current.overview) showOverview(false)
    else if (latest.current.black) blank(false)
    else if (latest.current.projection) project(false)
    else finishNow()
  }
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
        exitStage()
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

  function advance(direction: 1 | -1) {
    if (black) {
      blank(false)
      return
    }
    if (direction > 0 && step < steps) {
      reveal(step + 1)
      return
    }
    if (direction < 0 && step > 1) {
      reveal(step - 1)
      return
    }
    const target = page + direction
    jump(target, direction > 0 ? 1 : counts[target])
  }
  function jump(target: number, show = 1) {
    if (target < 0 || target > last) return
    reveal(show)
    if (target === page) return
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
  const showId = useMemo(() => Symbol(), [deck, goalSeconds])
  const remote = useSlideHost(
    ref,
    showId,
    { page: page + 1, pages: last + 1, step, steps, black, picking: overview },
    projection,
    (move) => {
      if (move === 'blank' || move === 'restore') blank(move === 'blank')
      else advance(move === 'next' ? 1 : -1)
    },
    () => deck.slides[page].notes || '',
  )
  const remaining = goalSeconds - times.total / 1000
  const over = rehearsal && remaining < 0
  return (
    <dialog
      className="lyx-present"
      data-lyx-presenting=""
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        exitStage()
      }}
      onKeyDown={(e) => {
        if (e.key.toLowerCase() === 'g' && !hidden) {
          showOverview(!overview)
          return
        }
        if (overview) return
        if (['ArrowRight', 'PageDown', ' '].includes(e.key)) {
          e.preventDefault()
          advance(1)
        } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
          e.preventDefault()
          advance(-1)
        } else if (e.key === 'Home') jump(0)
        else if (e.key === 'End') jump(last, counts[last])
        else if (e.key.toLowerCase() === 'f') {
          project(!projection)
          blank(false)
          setNotes(false)
        } else if (e.key.toLowerCase() === 'b') blank(!black)
        else if (e.key.toLowerCase() === 'n' && !hidden) setNotes(!notes)
        else if (e.key.toLowerCase() === 'p') pause(!running)
      }}
    >
      <div className="lyx-present-inner" data-projection={projection}>
        {rehearsal && !hidden && (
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
            if (Math.abs(dx) > 45) {
              blockUntil.current = performance.now() + 450
              advance(dx > 0 ? -1 : 1)
            }
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (performance.now() > blockUntil.current) advance(1)
            }}
            aria-label="推进演示"
          >
            <Canvas key={page} deck={deck} page={page} step={step} />
          </button>
        </div>
        {projection && !black && (
          <Button
            icon={Minimize}
            label="退出投影预览"
            className="lyx-end-projection"
            onClick={() => project(false)}
          />
        )}
        {black && (
          <button className="lyx-blank-presentation" aria-label="恢复画面" onClick={() => blank(false)} />
        )}
        {notes && !hidden && (
          <div className="lyx-lectern">
            {deck.slides[page].notes || '此页没有演讲备注'}
            {page < last && <small>下一页　{deck.slides[page + 1].title}</small>}
          </div>
        )}
        {!hidden && (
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
              <Button
                label="上一页"
                icon={ChevronLeft}
                disabled={!page && step === 1}
                onClick={() => advance(-1)}
              />
              <button
                type="button"
                aria-label="选择放映页"
                title="选择放映页 (G)"
                onClick={() => showOverview(true)}
                className="lyx-slide-counter"
              >
                {page + 1} / {last + 1}
                {steps > 1 && (
                  <small>
                    第 {step} / {steps} 步
                  </small>
                )}
              </button>
              <Button
                label="下一页"
                icon={ChevronRight}
                disabled={page === last && step === steps}
                onClick={() => advance(1)}
              />
            </div>
            <div className="lyx-inline">
              {remote.button}
              <Button
                icon={Monitor}
                label="投影预览"
                onClick={() => {
                  setNotes(false)
                  project(true)
                }}
              />
              <Button
                label="显示演讲备注"
                icon={FileText}
                aria-pressed={notes}
                onClick={() => setNotes(!notes)}
              />
              <Button label={rehearsal ? '结束并记录' : '退出放映'} icon={X} onClick={finishNow} />
            </div>
          </div>
        )}
        {remote.panel}
        {overview && (
          <section className="lyx-slide-overview">
            <div className="lyx-line">
              <strong>选择放映页</strong>
              <Button label="关闭选页" icon={X} onClick={() => showOverview(false)} />
            </div>
            <div className="lyx-overview-list">
              {deck.slides.map((slide, i) => (
                <button
                  key={i}
                  type="button"
                  data-active={page === i}
                  onClick={() => {
                    jump(i)
                    showOverview(false)
                  }}
                >
                  <Canvas deck={deck} page={i} />
                  <span>
                    {i + 1}　{slide.title || '未命名'}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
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
          左右滑动翻页或推进步骤，P 暂停，N 切换备注，G 选页，F 投影预览，B 暂时黑屏。演练记录保留最近 15
          次。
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
