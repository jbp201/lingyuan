import { useLayoutEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, FolderOpen, PanelLeft } from 'lucide-react'
import { show, useStoreStatus, useUI } from '../core/app'
import { chooseFolder, FolderList, useFolderState } from '../folders'
import { IconButton } from '../ui/primitives'
import type { Rail } from './rail'
import './navigation.css'

export function RailToggle({ rail }: { rail: Rail }) {
  if (!rail.desktop) return <IconButton icon={PanelLeft} label="切换侧栏" onClick={rail.toggle} />
  return (
    <button
      ref={rail.toggleButton}
      className="icon-btn"
      type="button"
      aria-label="切换侧栏"
      aria-expanded={!rail.compact}
      aria-keyshortcuts="Control+B"
      title={(rail.compact ? '展开侧栏' : '收起侧栏') + ' (Ctrl+B)'}
      onClick={rail.toggle}
    >
      <PanelLeft size={18} />
    </button>
  )
}

export function RailJump({ rail }: { rail: Rail }) {
  if (!rail.desktop || !rail.compact) return null
  return (
    <button
      type="button"
      className="ly-rail-jump"
      title="项目与对话"
      aria-label="项目与对话"
      popoverTarget={rail.id}
      aria-controls={rail.id}
    >
      <FolderOpen size={18} />
    </button>
  )
}

type Props = { rail: Rail; children: ReactNode }

export function RailGroups({ rail, sidebar, children }: Props & { sidebar: boolean }) {
  const owner = useStoreStatus((s) => s.scope)
  if (rail.desktop)
    return (
      <DesktopGroups rail={rail} key={owner}>
        {children}
      </DesktopGroups>
    )
  // Keep the mobile drawer and the browser's existing navigation intact.
  return (
    <>
      {(!rail.compact || sidebar) && (
        <div className="folder-nav">
          <div className="nav-rule" />
          <div className="history-title">项目文件夹</div>
          <FolderList onNavigate={() => show({ sidebar: false })} />
        </div>
      )}
      {!!children && (
        <>
          <div className="nav-rule" />
          <div className="history-title">最近对话</div>
          {children}
        </>
      )}
    </>
  )
}

function Section({
  label,
  id,
  action,
  current,
  children,
}: {
  label: string
  id: string
  action?: ReactNode
  current?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  useLayoutEffect(() => {
    if (current) setOpen(true)
  }, [current])
  return (
    <section className="ly-rail-section">
      <div className="ly-rail-heading">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          onKeyDown={(event) => {
            if (
              event.defaultPrevented ||
              event.altKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.metaKey ||
              event.nativeEvent.isComposing
            )
              return
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              setOpen(event.key === 'ArrowRight')
            }
          }}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {label}
        </button>
        {action}
      </div>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  )
}

function DesktopGroups({ rail, children }: Props) {
  const { id, compact, panel, dismiss } = rail
  // Don't load a library on a collapsed first start. After discovery, keep
  // expanded folders and the user's "more" position for this profile only.
  const [popup, setPopup] = useState<'idle' | 'open' | 'closed'>(compact ? 'idle' : 'closed')
  const thread = useUI((s) => s.thread)
  const page = useUI((s) => s.page)
  const { selected, pending, active } = useFolderState()
  const folder = selected?.id
  const visible = !compact || popup === 'open'

  useLayoutEffect(() => {
    dismiss()
    setPopup((state) => (compact && state === 'idle' ? 'idle' : 'closed'))
  }, [thread, page, compact, dismiss])

  // Keep the current row in its own scrollport. A streaming answer must not
  // pull the user away from a different section they are browsing.
  useLayoutEffect(() => {
    const root = panel.current
    const scroller = compact ? root : root?.parentElement
    if (!visible || !root || !scroller || (!thread && !folder)) return
    const reveal = () => {
      const row = root.querySelector<HTMLElement>(
        folder ? '.lyf-children button[aria-current="page"]' : '.history-item[data-active="true"]',
      )
      const item = row?.offsetHeight
        ? row
        : root.querySelector<HTMLElement>('.lyf-branch[data-selected="true"] > .lyf-branch-title')
      if (!item?.offsetHeight) return
      const box = scroller.getBoundingClientRect()
      const target = item.getBoundingClientRect()
      // Leave room for the sticky group name and the parent folder.
      if (target.top < box.top + 34) scroller.scrollTop -= box.top - target.top + 68
      else if (target.bottom > box.bottom) scroller.scrollTop += target.bottom - box.bottom + 40
    }
    const frame = requestAnimationFrame(reveal)
    const resize = new ResizeObserver(reveal)
    resize.observe(scroller)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [compact, visible, panel, thread, folder, active])

  return (
    <div
      ref={panel}
      id={id}
      className="ly-rail-groups"
      popover={compact ? 'auto' : undefined}
      role="navigation"
      aria-label="项目与对话"
      onToggle={(event) => {
        if (event.currentTarget === event.target)
          setPopup(event.currentTarget.matches(':popover-open') ? 'open' : 'closed')
      }}
    >
      {(!compact || popup !== 'idle') && (
        <>
          <Section
            label="项目文件夹"
            id={id + '-folders'}
            current={folder ? thread || folder : undefined}
            action={
              <button
                type="button"
                className="ly-rail-open"
                title="打开其他文件夹并新建对话"
                aria-label="打开其他文件夹"
                disabled={pending}
                onClick={() => void chooseFolder({ intent: 'new', onNavigate: dismiss })}
              >
                <FolderOpen size={14} /> 打开
              </button>
            }
          >
            <FolderList onNavigate={dismiss} />
          </Section>
          {!!children && (
            <Section label="最近对话" id={id + '-recent'} current={folder ? undefined : thread}>
              {children}
            </Section>
          )}
        </>
      )}
    </div>
  )
}
