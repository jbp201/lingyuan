import { useId } from 'react'
import { BriefcaseBusiness, CodeXml, FolderOpen, GraduationCap } from 'lucide-react'
import type { Project } from '../core/types'
import type { Space } from './model'
import { openPlan } from '../core/app'
import { shortDay, dayOf, overdue } from '../planner/dates'

export function ProjectBadge({
  item,
  small = false,
}: {
  item: Pick<Project, 'color' | 'preset'>
  small?: boolean
}) {
  const Icon =
    item.preset === 'thesis'
      ? GraduationCap
      : item.preset === 'office'
        ? BriefcaseBusiness
        : item.preset === 'delivery'
          ? CodeXml
          : FolderOpen
  return (
    <span
      aria-hidden="true"
      data-color={item.color}
      className={'ly-project-tone ly-project-badge' + (small ? ' is-small' : '')}
    >
      <Icon strokeWidth={1.85} size={small ? 18 : 25} />
    </span>
  )
}

export function ProjectArt() {
  const key = useId().replace(/:/g, '')
  return (
    <svg aria-hidden="true" focusable="false" className="ly-project-art" viewBox="0 0 340 220" fill="none">
      <defs>
        <linearGradient id={key + 'cover'} x1="0" y1="0" x2=".58" y2="1">
          <stop stopColor="#8276FF" />
          <stop offset="1" stopColor="#5044CD" />
        </linearGradient>
        <linearGradient id={key + 'paper'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#FFFFFE" />
          <stop offset="1" stopColor="#DFE5FF" />
        </linearGradient>
      </defs>
      <path d="M20 114 146 42l156 78-126 74Z" stroke="currentColor" opacity=".15" strokeDasharray="4 8" />
      <path d="m22 163 118-35 158 41-120 40Z" fill="#4D42AC" opacity=".09" />
      <g transform="rotate(-10 170 110)">
        <path
          d="M69 58a10 10 0 0 1 10-10h54l17 20h103a11 11 0 0 1 11 11v93a13 13 0 0 1-13 13H81a12 12 0 0 1-12-12Z"
          fill="#4231A7"
        />
        <path
          d="M73 55a10 10 0 0 1 10-10h54l17 20h103a11 11 0 0 1 11 11v92a13 13 0 0 1-13 13H85a12 12 0 0 1-12-12Z"
          fill="#7966DE"
        />
        <g transform="rotate(10 187 90)" className="ly-project-leaf">
          <rect
            x="108"
            y="29"
            width="143"
            height="131"
            rx="11"
            fill={'url(#' + key + 'paper)'}
            stroke="#BEBCF5"
          />
          <rect x="121" y="45" width="18" height="19" rx="5" fill="#0F9380" />
          <path
            d="m125 55 4 4 6-9"
            stroke="white"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M150 51h85m-85 10h47M122 79h79m-79 10h58"
            stroke="#989BD4"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path d="M211 93V79m10 14V71m10 22V62" stroke="#6B61DD" strokeWidth="5" strokeLinecap="round" />
        </g>
        <path
          d="M78 92q-4-13 10-13h51l17 16h115q13 0 16 14l13 61c1 7-3 14-12 14H101c-6 0-10-6-11-12Z"
          fill="#352C94"
          opacity=".76"
        />
        <path
          d="M79 89q-4-13 10-13h51l17 16h115q13 0 16 14l13 61c1 7-3 14-12 14H102c-6 0-10-6-11-12Z"
          fill={'url(#' + key + 'cover)'}
          stroke="#A398FF"
          strokeWidth="1.6"
        />
        <path
          d="M108 119h34m-32 11h58"
          stroke="#EEEFFF"
          strokeWidth="5"
          opacity=".82"
          strokeLinecap="round"
        />
        <rect x="241" y="144" width="35" height="12" rx="6" fill="#BAF3E5" transform="skewX(5)" />
      </g>
      <g fill="currentColor">
        <path d="M37 68h5v22h-5z M29 76h21v5H29z" opacity=".72" />
        <circle cx="279" cy="33" r="5" opacity=".6" />
      </g>
      <path d="m51 125 13 7-12 10-12-8Z" fill="#16AF93" />
      <path d="M304 64q1 15 16 16-15 2-16 17-2-15-17-17 15-1 17-16" fill="#FFA858" />
    </svg>
  )
}

export function ScheduleRail({ space, now }: { space: Space; now: number }) {
  const milestones = space.milestones
  if (!milestones.length) return null
  const next = milestones.findIndex((m) => m.state !== 'done')
  return (
    <div className="ly-project-rail" role="group" aria-label="项目里程碑">
      {milestones.map((task, i) => (
        <button
          key={task.id}
          data-state={task.state}
          data-late={overdue(task, now)}
          aria-current={i === next ? 'step' : undefined}
          onClick={() => openPlan({ taskId: task.id })}
          title={task.title}
        >
          <time>{task.start ? shortDay(dayOf(task.start)) : '未排期'}</time>
          <span aria-hidden="true" />
          <b>{task.title}</b>
          <small>
            {task.state === 'done'
              ? '完成'
              : overdue(task, now)
                ? '逾期'
                : task.state === 'doing'
                  ? '进行中'
                  : i === next
                    ? '下一项'
                    : '待办'}
          </small>
        </button>
      ))}
    </div>
  )
}

export function Progress({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.round((done * 100) / total) : 0
  return (
    <div
      className="ly-project-meter"
      role="progressbar"
      aria-label="日程完成进度"
      aria-valuemin={0}
      aria-valuenow={done}
      aria-valuemax={Math.max(total, 1)}
      aria-valuetext={total ? '完成 ' + done + ' / ' + total + ' 项' : '还没有日程'}
    >
      <span style={{ width: percent + '%' }} />
    </div>
  )
}
