import {
  ArrowUpRight,
  BookOpen,
  ChartNoAxesCombined,
  Code2,
  FileText,
  FlaskConical,
  MonitorSmartphone,
  PenLine,
  Presentation,
} from 'lucide-react'
import { go, newest, openStudio, openThread, useData, useUI, when, scope, openPlan } from '../core/app'
import { usePlannerStatus } from '../planner/status'
import { PlannerCompact } from '../planner/PlannerCompact'
import { skillById } from '../core/skills'
import { useAccount } from '../core/models'
import { Composer, invokeSkill } from './Composer'
import { DeviceActions } from './DeviceActions'
import { DraftShelf } from './DraftShelf'
import type { Glyph } from './primitives'

function Flight() {
  return (
    <svg aria-hidden="true" className="flight" viewBox="0 0 166 76" fill="none">
      <defs>
        <linearGradient id="wing" x1=".08" y1=".1" x2=".8" y2="1">
          <stop stopColor="#9782ff" />
          <stop offset=".5" stopColor="#645cf1" />
          <stop offset="1" stopColor="#2940b7" />
        </linearGradient>
        <linearGradient id="fold" x1="0" y1="1" x2=".9" y2=".15">
          <stop stopColor="#a6cafa" />
          <stop offset="1" stopColor="#d7d1ff" />
        </linearGradient>
      </defs>
      <path
        d="M5 60Q34 43 40 55C51 75 14 76 29 54Q39 38 76 39"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeDasharray="3 5"
        strokeLinecap="round"
      />
      <g className="glider">
        <path fill="url(#wing)" d="M53 28 121 7 99 62 79 44 69 53 67 38Z" />
        <path fill="url(#fold)" d="M53 28 121 7 67 38Z" />
        <path fill="#2e36a6" d="m67 38 54-31-48 34-4 12Z" />
        <path fill="#bcaaff" d="m73 41 48-34-41 38-11 8Z" />
        <path fill="url(#wing)" d="M76 40 121 7 99 62Z" />
      </g>
      <path
        d="M132 33c1.4 7 3.4 9 10.5 10.5-7.1 1.5-9.1 3.5-10.5 10.5-1.5-7-3.5-9-10.5-10.5 7-1.5 9-3.5 10.5-10.5Z"
        fill="#47c9b6"
      />
      <path
        d="M150 15c.9 4.6 2.5 6.1 7 7-4.5 1-6.1 2.4-7 7-1-4.6-2.4-6-7-7 4.6-.9 6-2.4 7-7Z"
        fill="#9181ff"
      />
    </svg>
  )
}
type Shortcut = { title: string; desc: string; icon: Glyph; tone: string; fn: () => void }
const quick: Shortcut[] = [
  {
    title: '研究文献',
    desc: '检索、精读和引用',
    icon: BookOpen,
    tone: 'indigo',
    fn: () => openStudio({ kind: 'research', title: '文献笔记' }),
  },
  { title: '写作办公', desc: '从文稿到演示', icon: FileText, tone: 'blue', fn: () => openStudio() },
  { title: '编写代码', desc: '打开项目或网页', icon: Code2, tone: 'teal', fn: () => go('code') },
  {
    title: '设备接力',
    desc: '手机与电脑同步',
    icon: MonitorSmartphone,
    tone: 'amber',
    fn: () => go('link'),
  },
]
const prompts = [
  ['research-team', '研究课题', '帮我把以下研究方向拆成可验证的问题、文献检索计划和时间表。我的方向是'],
  ['office-clerk', '起草文档', '请把以下要点整理为一份结构清晰的工作简报，未确定的事项单独列出。'],
  ['statistics', '分析数据', '请检查这组数据的质量和适用的分析方法，然后给出可复算的结论。'],
  ['full-stack', '开发应用', '帮我设计并实现一个能离线使用的网页应用。主要功能是'],
  ['slides', '制作演示', '根据下面的材料做一份可演练的演示稿，每页有讲者备注。'],
]
export function Home() {
  const role = skillById(useUI((s) => s.skillId))
  const threads = useData((s) => s.threads)
  const recent = newest(threads.filter((t) => !t.archived)).slice(0, 3)
  const due = usePlannerStatus((s) => s.overdue + s.today)
  const name = useAccount((s) => s.snapshot?.profile?.displayName)
  return (
    <div className="home-surface">
      <div className="home-inner">
        <div className="home-hero">
          <Flight />
          <h1>
            {role ? (
              role.name
            ) : (
              <>
                {name && name.length <= 8 ? name + '，' : ''}今天想完成<span>什么？</span>
              </>
            )}
          </h1>
          <p>{role ? role.description : '从一个想法开始，或把手头的材料交给灵元。'}</p>
        </div>
        <Composer />
        <DeviceActions home />
        {due > 0 && <PlannerCompact scope={scope()} open={openPlan} />}
        <div className="prompt-row">
          {role
            ? role.examples.map((prompt) => (
                <button key={prompt} onClick={() => invokeSkill(role, prompt)}>
                  {prompt}
                  <ArrowUpRight size={13} />
                </button>
              ))
            : prompts.map(([role, name, text], i) => {
                const Icon = [FlaskConical, PenLine, ChartNoAxesCombined, Code2, Presentation][i]
                return (
                  <button key={role} onClick={() => invokeSkill(skillById(role)!, text)}>
                    <Icon size={15} />
                    {name}
                  </button>
                )
              })}
        </div>
        <div className="launch-title">
          <h2>常用工具</h2>
          <div className="row">
            <DraftShelf small />
            <button className="text-btn subtle" onClick={() => go('tools')}>
              所有工具
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
        <div className="quick-grid">
          {quick.map(({ icon: Icon, title, desc, tone, fn }) => (
            <button key={title} onClick={fn}>
              <span className={'tone ' + tone}>
                <Icon size={22} strokeWidth={1.75} />
              </span>
              <div>
                <strong>{title}</strong>
                <small>{desc}</small>
              </div>
            </button>
          ))}
        </div>
        {recent.length > 0 && (
          <section className="home-recent">
            <div className="launch-title">
              <h2>继续工作</h2>
              <button className="text-btn subtle" onClick={() => go('tasks')}>
                全部任务
                <ArrowUpRight size={14} />
              </button>
            </div>
            {recent.map((t) => (
              <button className="recent-item" key={t.id} onClick={() => openThread(t.id)}>
                <span className="small-dot" data-state={t.entries.at(-1)?.state} />
                <span>{t.title}</span>
                <small>
                  {t.origin ? t.origin.name + ' · ' : ''}
                  {when(t.updated)}
                </small>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}
