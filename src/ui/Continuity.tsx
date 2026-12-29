import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, CircleCheckBig, FileCode2, MessageSquareText } from 'lucide-react'
import { go, newest, openThread, scope, when } from '../core/app'
import { useTasks } from './useTasks'
import { busy } from '../core/runner'
import { pendingQuestion } from '../core/questions'
import { useHub } from '../sync/coordinator'
import { usePlanLinks } from '../sync/plan-bridge'
import { moreIndex, type Result } from './search-index'

export function Attention() {
  const requests = useHub((s) => s.requests.length)
  const calendars = usePlanLinks((s) => s.links.filter((l) => l.phase === 'invite' || l.conflict).length)
  const active = useTasks()
    .filter((t) => !t.archived)
    .map(busy)
  const needs = active.filter((entry) => !!entry?.approval).length
  const questions = active.filter(pendingQuestion).length
  if (!needs && !requests && !calendars && !questions) return null
  return (
    <button className="ly-next-review" onClick={() => go('tasks')}>
      <CircleCheckBig size={19} />
      <b>
        {[
          requests ? requests + ' 个接力请求' : '',
          questions ? questions + ' 个问题待回答' : '',
          needs ? needs + ' 项操作待审核' : '',
          calendars ? calendars + ' 条日程待确认' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </b>
      <span>
        去处理 <ArrowRight size={14} />
      </span>
    </button>
  )
}
const labels = ['全部', '对话', '作品'] as const
export function ContinueWork() {
  const [works, fill] = useState<Result[]>([])
  const [view, pick] = useState<(typeof labels)[number]>('全部')
  const threads = useTasks()
  useEffect(() => {
    const owner = scope()
    let active = true
    const load = () =>
      void moreIndex(owner)
        .then((rows) => {
          if (active && scope() === owner) fill(rows.filter((r) => r.group === '作品'))
        })
        .catch(() => {})
    const timer = setTimeout(load, 300)
    window.addEventListener('lingyuan:studio-changed', load)
    window.addEventListener('lingyuan:board-change', load)
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener('lingyuan:studio-changed', load)
      window.removeEventListener('lingyuan:board-change', load)
    }
  }, [])
  const recent = newest(threads.filter((t) => !t.archived))
    .slice(0, 8)
    .map((t) => {
      const running = busy(t)
      const caption =
        running?.state === 'review'
          ? pendingQuestion(running)
            ? '待回答'
            : '待审核'
          : running
            ? '执行中'
            : (t.origin?.name ?? (t.workspace ? '项目助手' : '对话'))
      return {
        title: t.title,
        key: t.id,
        icon: t.workspace ? FileCode2 : MessageSquareText,
        note: caption,
        at: t.updated,
        state: running?.state,
        open: () => openThread(t.id),
      }
    })
  const rows = [...(view === '作品' ? [] : recent), ...(view === '对话' ? [] : works)]
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 5)
  if (!recent.length && !works.length) return null
  return (
    <section className="home-recent">
      <div className="launch-title">
        <h2>继续工作</h2>
        {!!works.length && !!recent.length && (
          <div className="ly-recents-tabs">
            {labels.map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => pick(v)}>
                {v}
              </button>
            ))}
          </div>
        )}
        <button className="text-btn subtle" onClick={() => go(view === '作品' ? 'studio' : 'tasks')}>
          {view === '作品' ? '科研办公' : '全部任务'}
          <ArrowUpRight size={14} />
        </button>
      </div>
      {rows.map((row) => {
        const Icon = row.icon
        const status = 'state' in row ? row.state : undefined
        return (
          <button className="recent-item ly-recent" key={row.key} onClick={row.open}>
            <Icon size={16} />
            <span>{row.title}</span>
            {status && <i className="small-dot" data-state={status} />}
            <small>{row.note.split(' · ')[0]}</small>
            <time>{when(row.at || Date.now())}</time>
          </button>
        )
      })}
    </section>
  )
}
