import { useLayoutEffect, useState } from 'react'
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
import { go, show, useData, useUI, ui, scope, openPlan } from '../core/app'
import { usePlannerStatus } from '../planner/status'
import { PlannerCompact } from '../planner/PlannerCompact'
import { skillById } from '../core/skills'
import { Composer } from './Composer'
import { DeviceActions } from './DeviceActions'
import { useDraftList } from '../core/drafts'
import { DraftShelf } from './DraftShelf'
import RecoveryShelf from '../recovery/Shelf'
import { Attention, ContinueWork } from './Continuity'
import { defaultLayout, modes, promptNames, shortcut, starters } from './layout'
import { icons } from './navigation'
import { isAndroid } from '../platform'
import { useMedia } from './media'
import TourCard from '../onboarding/TourCard'
import { PhoneNext, usePhoneNext } from '../mobile/home/PhoneNext'
import { CaptureShortcuts, PhoneStarters } from '../mobile/CaptureShortcuts'

/** Switching a shortcut in an open draft must not reset its folder, text or materials. */
function StartActions({ role }: { role: ReturnType<typeof skillById> }) {
  const layout = useData((s) => s.layout) || defaultLayout
  const favorites = useData((s) => s.favorites)
  const choices = [...new Set([...favorites.slice(0, 3), ...modes[layout.preset].roles])]
    .map(skillById)
    .filter((s) => !!s)
    .slice(0, 4)
  const select = (id: string, prompt?: string) => {
    const draft = ui().draft
    show({ skillId: id, ...(prompt ? { draft: [draft, prompt].filter(Boolean).join('\n\n') } : {}) })
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  }
  const examples = role
    ? [...new Set([starters[role.id], ...role.examples].filter(Boolean))].slice(0, 4)
    : []
  if (role && !examples.length) return null
  return (
    <details className="ly-home-skills" key={role?.id || 'skills'}>
      <summary>{role ? '示例问法' : '常用技能'}</summary>
      <div className="ly-start-actions" aria-label={role ? '常用问题' : '常用技能'}>
        {role
          ? examples.map((prompt) => (
              <button key={prompt} onClick={() => select(role.id, prompt)} title={prompt}>
                <span>{prompt}</span>
                <ArrowUpRight size={14} />
              </button>
            ))
          : choices.map((skill) => {
              const Icon = icons[skill.icon] || BookOpenText
              return (
                <button key={skill.id} title={skill.name} onClick={() => select(skill.id)}>
                  <Icon size={16} />
                  <span>{promptNames[skill.id] || skill.name}</span>
                </button>
              )
            })}
      </div>
    </details>
  )
}

// Wide and narrow layouts put the composer in different positions. Defer
// moving it while the editor owns an IME selection / undo stack or a dialog owns its local draft.
function useDockedInput() {
  const narrow = useMedia('(max-width:760px)')
  const [docked, move] = useState(narrow)
  useLayoutEffect(() => {
    if (isAndroid || narrow === docked) return
    const editing = () =>
      document.querySelector(
        'dialog[open], .ly-start .compose-shell:focus-within, .ly-start .ly-draft-size[data-expanded="true"]',
      )
    if (!editing()) {
      move(narrow)
      return
    }

    // Losing focus can be the first half of clicking Send, an attachment, or a tool.
    // Wait for the gesture to finish and for any replacement dialog to open.
    let pressed = false
    let frame = 0
    const resume = () => {
      if (frame || pressed) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!pressed && !editing()) move(narrow)
      })
    }
    const down = () => {
      pressed = true
    }
    const up = () => {
      pressed = false
      resume()
    }
    document.addEventListener('focusout', resume)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    const watch = new MutationObserver(resume)
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open', 'data-expanded'],
    })
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      document.removeEventListener('focusout', resume)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', up)
    }
  }, [docked, narrow])
  return isAndroid || docked
}

export function Home() {
  return isAndroid ? <PhoneHome /> : <Surface />
}
function PhoneHome() {
  const phone = usePhoneNext()
  return <Surface phone={phone} />
}
function Surface({ phone }: { phone?: ReturnType<typeof usePhoneNext> }) {
  const role = skillById(useUI((s) => s.skillId))
  const folder = useUI((s) => s.nextWorkspace)
  const project = useUI((s) => s.project)
  const space = useData((s) => s.projects.find((p) => p.id === project))
  const layout = useData((s) => s.layout) || defaultLayout
  const fixed = useHomePins()
  const [managing, manage] = useState(false)
  const index = useHomeLibrary(managing || layout.showRecent || fixed.length > 0)
  const due = usePlannerStatus((s) => s.overdue + s.today)
  const mobile = useDockedInput()
  const [expanded, expand] = useState(false)
  const empty = useData((s) => !s.threads.some((t) => !t.archived))
  const label = role?.name || space?.title || '新对话'
  const hasDraft = useDraftList((s) => s.items.some((item) => item.key !== 'start'))
  const first = empty && !role && !folder && !project && !fixed.length && !hasDraft
  return (
    <div
      className={'home-surface ly-start' + (mobile ? ' ly-start-touch' : '')}
      data-role={!!role}
      data-blank={first}
    >
      <div className="home-inner">
        <div className="ly-start-main">
          <div className="home-hero">
            <h1 title={role?.description || label}>{label}</h1>
          </div>
          {mobile ? !phone && <CaptureShortcuts /> : <Composer />}
        </div>
        <div className="ly-start-library">
          {phone ? <PhoneNext state={phone} /> : <Attention />}
          <RecoveryShelf project={project} folder={folder?.id} />
          {!phone && <DeviceActions home />}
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
          {layout.showRecent && (
            <ContinueWork
              key={folder?.id || project || 'all'}
              index={index || []}
              limit={mobile ? 3 : 4}
              omit={phone?.omit}
              folder={folder?.id}
              project={project}
            />
          )}
          <section className="ly-start-shelf" data-open={expanded}>
            <div className="ly-shelf-heading">
              <button
                type="button"
                className="ly-shelf-disclose"
                aria-expanded={expanded}
                aria-controls="ly-start-tools"
                onClick={() => expand(!expanded)}
              >
                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}常用工具
              </button>
              <div className="row">
                {!(phone?.active && phone.first?.kind === 'saved') && <DraftShelf small />}
                {expanded && (
                  <>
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
                      所有工具
                      <ArrowUpRight size={14} />
                    </button>
                  </>
                )}
                {!expanded && first && <TourCard />}
              </div>
            </div>
            <div id="ly-start-tools" hidden={!expanded}>
              <div className="ly-start-links">
                {layout.quick.map((key) => {
                  const tool = shortcut(key)
                  if (!tool) return null
                  return (
                    <button type="button" key={key} onClick={tool.open}>
                      <tool.icon size={18} />
                      <span>{tool.title}</span>
                      <small>{tool.desc}</small>
                      <ChevronRight size={14} />
                    </button>
                  )
                })}
              </div>
              {expanded && (
                <>
                  <StartActions role={role} />
                  {mobile && (
                    <details className="ly-home-skills">
                      <summary>常用任务</summary>
                      <PhoneStarters />
                    </details>
                  )}
                  <nav className="ly-start-help" aria-label="帮助与练习">
                    <button onClick={() => show({ activeDialog: 'manual' })}>
                      <BookOpenText size={15} />
                      使用手册
                    </button>
                    <button onClick={() => go('samples')}>
                      <GraduationCap size={16} />
                      练习材料
                    </button>
                  </nav>
                  <TourCard />
                </>
              )}
            </div>
          </section>
        </div>
      </div>
      {mobile && (
        <div className="ly-phone-dock">
          {phone && <CaptureShortcuts />}
          <Composer />
        </div>
      )}
    </div>
  )
}
