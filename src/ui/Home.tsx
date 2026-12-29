import { useState } from 'react'
import { ArrowUpRight, BookOpenText, GraduationCap, SlidersHorizontal, Sparkles, Pin } from 'lucide-react'
import HomePins, { useHomeLibrary } from './HomePins'
import { useHomePins } from './pins'
import { go, show, useData, useUI, scope, openPlan } from '../core/app'
import { usePlannerStatus } from '../planner/status'
import { PlannerCompact } from '../planner/PlannerCompact'
import { skillById } from '../core/skills'
import { useAccount } from '../core/models'
import { Composer, invokeSkill } from './Composer'
import { DeviceActions } from './DeviceActions'
import { DraftShelf } from './DraftShelf'
import { HomeGlyph } from './HomeGlyph'
import { Attention, ContinueWork } from './Continuity'
import { defaultLayout, modes, promptNames, shortcut, starters } from './layout'
import { icons } from './navigation'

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
export function Home() {
  const role = skillById(useUI((s) => s.skillId))
  const layout = useData((s) => s.layout) || defaultLayout
  const favorites = useData((s) => s.favorites)
  const fixed = useHomePins()
  const [managing, manage] = useState(false)
  const index = useHomeLibrary(managing || layout.showRecent || fixed.length > 0)
  const prompts = [...new Set([...favorites.slice(0, 4), ...modes[layout.preset].roles])]
    .filter((k) => !!skillById(k))
    .slice(0, 5)
  const due = usePlannerStatus((s) => s.overdue + s.today)
  const name = useAccount((s) => s.snapshot?.profile?.displayName)
  const showHelp = useData(
    (s) => !s.threads.length && !s.notes.length && !s.projects.some((project) => !project.exercise),
  )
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
                {name && name.length <= 8 && <span className="ly-home-name">{name}</span>}
                <span className="ly-home-question">
                  今天想完成<span>什么？</span>
                </span>
              </>
            )}
          </h1>
          <p>{role ? role.description : modes[layout.preset].note}</p>
        </div>
        <Composer />
        <div className="prompt-row">
          {role
            ? role.examples.map((prompt) => (
                <button key={prompt} onClick={() => invokeSkill(role, prompt)}>
                  {prompt}
                  <ArrowUpRight size={13} />
                </button>
              ))
            : prompts.map((key) => {
                const skill = skillById(key)
                if (!skill) return null
                const Icon = icons[skill.icon] || Sparkles
                return (
                  <button key={key} onClick={() => invokeSkill(skill, starters[key] || skill.examples[0])}>
                    <Icon size={15} />
                    {promptNames[key] || skill.name}
                  </button>
                )
              })}
        </div>
        {(!!fixed.length || managing) && (
          <HomePins pins={fixed} manage={managing} hide={!!role} close={() => manage(false)} more={index} />
        )}
        <Attention />
        <DeviceActions home />
        {layout.showAgenda && due > 0 && <PlannerCompact scope={scope()} open={openPlan} />}
        <div className="launch-title">
          <h2>常用工具</h2>
          <div className="row">
            <DraftShelf small />
            <button
              className="text-btn subtle ly-manage-pins"
              aria-label="管理首页固定项"
              title="管理首页固定项"
              onClick={() => manage(true)}
            >
              <Pin size={14} />
              <span>固定</span>
            </button>
            <button
              className="text-btn subtle"
              aria-label="编辑常用工具"
              title="编辑常用工具"
              onClick={() => show({ activeDialog: 'layout' })}
            >
              <SlidersHorizontal size={14} />
              <span>编辑</span>
            </button>
            <button className="text-btn subtle" onClick={() => go('tools')}>
              所有工具
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
        <div className="quick-grid">
          {layout.quick.map((key) => {
            const tool = shortcut(key)
            if (!tool) return null
            return (
              <button key={key} onClick={tool.open} data-tone={tool.tone}>
                <HomeGlyph tool={tool} />
                <div>
                  <strong>{tool.title}</strong>
                  <small>{tool.desc}</small>
                </div>
                <ArrowUpRight className="ly-launch-arrow" size={15} />
              </button>
            )
          })}
        </div>
        {showHelp && !role && (
          <nav className="ly-first-steps" aria-label="第一次使用">
            <button onClick={() => show({ activeDialog: 'manual' })}>
              <BookOpenText size={15} />
              打开使用手册
            </button>
            <i />
            <button onClick={() => go('samples')}>
              <GraduationCap size={16} />
              试用练习材料
            </button>
          </nav>
        )}
        {layout.showRecent && <ContinueWork index={index || []} />}
      </div>
    </div>
  )
}
