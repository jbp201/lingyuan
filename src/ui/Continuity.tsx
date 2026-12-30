import { useState } from 'react'
import { ArrowRight, ArrowUpRight, CircleCheckBig, FileCode2, MessageSquareText } from 'lucide-react'
import { go, newest, openThread, when } from '../core/app'
import { useTasks } from './useTasks'
import { busy } from '../core/runner'
import { pendingQuestion } from '../core/questions'
import { useHub } from '../sync/coordinator'
import { usePlanLinks } from '../sync/plan-bridge'
import type { Result } from './search-index'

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
export function ContinueWork({
  index,
  limit = 5,
  folder,
  project,
  omit,
}: {
  index: Result[]
  limit?: number
  folder?: string
  project?: string
  omit?: ReadonlySet<string>
}) {
  const [view, pick] = useState<(typeof labels)[number]>('全部')
  const threads = useTasks()
  const relevant = threads.filter(
    (t) => !t.archived && (!folder || t.workspace?.id === folder) && (!project || t.project === project),
  )
  const linked =
    folder || project
      ? new Set(
          relevant.flatMap((t) => t.entries.flatMap((e) => (e.artifacts || []).map((a) => 'work/' + a.id))),
        )
      : undefined
  const works = index.filter((r) => r.group === '作品' && (!linked || linked.has(r.key)))
  const recent = newest(omit ? relevant.filter((t) => !omit.has(t.id)) : relevant)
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
  const current = works.length && recent.length ? view : '全部'
  const rows = [...(current === '作品' ? [] : recent), ...(current === '对话' ? [] : works)]
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, limit)
  if (!recent.length && !works.length) return null
  return (
    <section className="home-recent">
      <div className="launch-title">
        <h2>{folder || project ? '项目最近记录' : '继续工作'}</h2>
        {!!works.length && !!recent.length && (
          <div className="ly-recents-tabs">
            {labels.map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => pick(v)}>
                {v}
              </button>
            ))}
          </div>
        )}
        <button className="text-btn subtle" onClick={() => go(current === '作品' ? 'studio' : 'tasks')}>
          {current === '作品' ? '科研办公' : '全部任务'}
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
