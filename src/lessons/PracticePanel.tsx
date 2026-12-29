import { useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpenCheck, Check, ChevronDown, FileText } from 'lucide-react'
import { openStudio, go as navigate } from '../core/app'
import type { Project } from '../core/types'
import { changeProject } from '../projects/actions'
import { practice } from './model'
import './lessons.css'

export default function PracticePanel({ project }: { project: Project }) {
  const info = project.exercise!
  const track = practice[info.track]
  const count = track.steps.length
  const [step, move] = useState(
    () =>
      info.active ??
      Math.max(
        0,
        track.steps.findIndex((_, n) => !info.correct.includes(n)),
      ),
  )
  const [selection, answer] = useState<number>()
  const [expanded, expand] = useState(info.correct.length < count)
  const current = track.steps[step]
  const file = track.files[current.work]
  const ready = info.correct.includes(step)
  const chosen = selection ?? (ready ? current.answer : undefined)
  const correct = chosen === current.answer
  const next = track.steps.findIndex((_, n) => n > step && !info.correct.includes(n))
  const first = track.steps.findIndex((_, n) => !info.correct.includes(n))
  const go = (n: number) => {
    answer(undefined)
    move(n)
    changeProject(project.id, { exercise: { ...info, active: n } })
  }
  const mark = (n: number) => {
    answer(n)
    if (!ready && n === current.answer)
      changeProject(project.id, { exercise: { ...info, correct: [...info.correct, step] } })
  }
  const open = () => {
    openStudio({ kind: file.kind, itemId: info.items[current.work], locator: current.locator })
  }
  return (
    <section className="ly-learn-session">
      <button className="ly-learn-sum" onClick={() => expand(!expanded)} aria-expanded={expanded}>
        <BookOpenCheck size={19} />
        <b>{info.correct.length === count ? '已完成项目练习' : '项目练习'}</b>
        <span>
          {info.correct.length} / {count} 已核对
        </span>
        <ChevronDown size={16} />
      </button>
      {expanded && (
        <>
          <nav aria-label="练习步骤">
            {track.steps.map((item, i) => (
              <button
                key={item.title}
                aria-pressed={i === step}
                title={item.title}
                data-done={info.correct.includes(i)}
                onClick={() => go(i)}
              >
                {info.correct.includes(i) ? <Check size={15} /> : <span>{i + 1}</span>}
                <b>{item.title}</b>
              </button>
            ))}
          </nav>
          <div className="ly-learn-step">
            <div>
              <small>第 {step + 1} 步 · 使用模拟原始数据</small>
              <h3>{current.title}</h3>
              <p>{current.guide}</p>
              <button className="btn sm" onClick={open}>
                <FileText size={15} />
                {file.label}
                <ArrowRight size={14} />
              </button>
              <small>查看后可从项目概览继续。问题按创建时的数据核对。</small>
            </div>
            <div>
              <b>{current.check}</b>
              <div className="ly-learn-answers" role="group" aria-label="选择练习答案">
                {current.options.map((option, i) => (
                  <button
                    key={option}
                    data-match={chosen === i ? correct : undefined}
                    aria-pressed={chosen === i}
                    onClick={() => mark(i)}
                  >
                    <span>{String.fromCharCode(65 + i)}</span>
                    {option}
                  </button>
                ))}
              </div>
              {chosen !== undefined && (
                <p role="status" className="ly-learn-answer" data-match={correct}>
                  {correct ? current.why : '还需要核对。请回到材料复查原始记录和统计口径，再试一次。'}
                </p>
              )}
            </div>
          </div>
          <footer>
            <button className="text-btn" disabled={!step} onClick={() => go(step - 1)}>
              <ArrowLeft size={14} />
              上一步
            </button>
            <button className="text-btn" onClick={() => navigate('samples')}>
              全部练习
            </button>
            <button
              className="text-btn"
              onClick={() => {
                if (ready && first >= 0) go(next >= 0 ? next : first)
                else if (step < count - 1) go(step + 1)
                else expand(false)
              }}
            >
              {ready && first >= 0 ? '核对下一项' : step < count - 1 ? '下一步' : '收起练习'}
              <ArrowRight size={14} />
            </button>
          </footer>
        </>
      )}
    </section>
  )
}
