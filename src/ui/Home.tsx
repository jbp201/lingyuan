import { useState } from 'react'
import {
  ArrowUpRight,
  BookOpenText,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Pin,
  SlidersHorizontal,
} from 'lucide-react'
import HomePins, { useHomeLibrary } from './HomePins'
import { useHomePins } from './pins'
import { go, show, useData, useUI, scope, openPlan } from '../core/app'
import { usePlannerStatus } from '../planner/status'
import { PlannerCompact } from '../planner/PlannerCompact'
import { skillById } from '../core/skills'
import { Composer, invokeSkill } from './Composer'
import { DeviceActions } from './DeviceActions'
import { DraftShelf } from './DraftShelf'
import { Attention, ContinueWork } from './Continuity'
import { defaultLayout, modes, promptNames, shortcut, starters } from './layout'
import { icons } from './navigation'
import { isAndroid } from '../platform'
import { useMedia } from './media'
import TourCard from '../onboarding/TourCard'
import { CaptureShortcuts, PhoneStarters } from '../mobile/CaptureShortcuts'

function StartActions({ role }: { role: ReturnType<typeof skillById> }) {
  const layout = useData((s) => s.layout) || defaultLayout
  const favorites = useData((s) => s.favorites)
  const choices = [...new Set([...favorites.slice(0, 3), ...modes[layout.preset].roles])]
    .map(skillById)
    .filter((s) => !!s)
    .slice(0, 4)
  return (
    <div className="ly-start-actions" aria-label={role ? '常用问题' : '从常用角色开始'}>
      {role
        ? role.examples.slice(0, 3).map((prompt) => (
            <button key={prompt} onClick={() => invokeSkill(role, prompt)} title={prompt}>
              <span>{prompt}</span>
              <ArrowUpRight size={14} />
            </button>
          ))
        : choices.map((skill) => {
            const Icon = icons[skill.icon] || BookOpenText
            return (
              <button
                key={skill.id}
                title={skill.name}
                onClick={() => invokeSkill(skill, starters[skill.id] || skill.examples[0])}
              >
                <Icon size={16} />
                <span>{promptNames[skill.id] || skill.name}</span>
              </button>
            )
          })}
    </div>
  )
}

export function Home() {
  const role = skillById(useUI((s) => s.skillId))
  const folder = useUI((s) => s.nextWorkspace)
  const project = useUI((s) => s.project)
  const space = useData((s) => s.projects.find((p) => p.id === project))
  const layout = useData((s) => s.layout) || defaultLayout
  const fixed = useHomePins()
  const [managing, manage] = useState(false)
  const index = useHomeLibrary(managing || layout.showRecent || fixed.length > 0)
  const due = usePlannerStatus((s) => s.overdue + s.today)
  const narrow = useMedia('(max-width: 760px)')
  const mobile = isAndroid || narrow
  const [expanded, expand] = useState<boolean>()
  const expandedNow = expanded ?? layout.preset !== 'daily'
  const hasHistory = useData((s) => s.threads.some((t) => !t.archived))
  const label = role?.name || folder?.name || space?.title
  return (
    <div className={'home-surface ly-start' + (mobile ? ' ly-start-touch' : '')} data-role={!!role}>
      <div className="home-inner">
        <div className="ly-start-main">
          <div className="home-hero">
            <h1 title={label}>{label || (mobile ? '新对话' : '准备做什么？')}</h1>
            {role && <p>{role.description}</p>}
          </div>
          {mobile ? <CaptureShortcuts /> : <Composer />}
          {(!mobile || role) && <StartActions role={role} />}
        </div>
        <div className="ly-start-library">
          <Attention />
          <DeviceActions home />
          {mobile && !hasHistory && !role && !fixed.length && <PhoneStarters />}
          {(!!fixed.length || managing) && (
            <HomePins
              pins={fixed}
              manage={managing}
              hide={!!role}
              close={() => manage(false)}
              more={index}
            />
          )}
          {layout.showAgenda && due > 0 && <PlannerCompact scope={scope()} open={openPlan} />}
          {layout.showRecent && <ContinueWork index={index || []} limit={mobile ? 3 : 5} />}
          <section className="ly-start-shelf">
            <div className="ly-shelf-heading">
              <button
                type="button"
                className="ly-shelf-disclose"
                aria-expanded={expandedNow}
                aria-controls="ly-start-tools"
                onClick={() => expand(!expandedNow)}
              >
                {expandedNow ? <ChevronDown size={16} /> : <ChevronRight size={16} />} 常用工具
              </button>
              <div className="row">
                <DraftShelf small />
                <button
                  className="text-btn subtle"
                  aria-label="管理首页固定项"
                  title="管理首页固定项"
                  onClick={() => manage(true)}
                >
                  <Pin size={15} />
                  <span>固定</span>
                </button>
                <button
                  className="text-btn subtle"
                  aria-label="编辑常用工具"
                  title="编辑常用工具"
                  onClick={() => show({ activeDialog: 'layout' })}
                >
                  <SlidersHorizontal size={15} />
                  <span>编辑</span>
                </button>
                <button className="text-btn subtle ly-shelf-all" onClick={() => go('tools')}>
                  所有工具 <ArrowUpRight size={14} />
                </button>
              </div>
            </div>
            <div className="ly-start-links" id="ly-start-tools" hidden={!expandedNow}>
              {layout.quick.map((key) => {
                const tool = shortcut(key)
                if (!tool) return null
                return (
                  <button key={key} type="button" onClick={tool.open}>
                    <tool.icon size={18} />
                    <span>{tool.title}</span>
                    <small>{tool.desc}</small>
                    <ChevronRight size={14} />
                  </button>
                )
              })}
            </div>
          </section>
          {!role && <TourCard />}
          {!mobile && !hasHistory && !role && (
            <nav className="ly-start-help" aria-label="第一次使用">
              <button onClick={() => show({ activeDialog: 'manual' })}>
                <BookOpenText size={15} />
                使用手册
              </button>
              <button onClick={() => go('samples')}>
                <GraduationCap size={16} />
                练习材料
              </button>
            </nav>
          )}
        </div>
      </div>
      {mobile && (
        <div className="ly-phone-dock">
          <Composer />
        </div>
      )}
    </div>
  )
}
