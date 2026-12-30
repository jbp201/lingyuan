import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeftRight, Check, Files, X } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import type { Listing } from './directory'
import { numbered } from './lines'
import { byUse, shortName, visibleTabs, type ReadingTab } from './tabs'
import './tabs.css'

type Props = {
  tabs: ReadingTab[]
  tree: Listing
  active?: string
  disabled: boolean
  select: (path: string) => void
  close: (path: string) => void
}
export function FileTabs({ tabs, tree, active, disabled, select, close }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef<string | undefined>(undefined)
  const [count, limit] = useState(2)
  const [all, expand] = useState(false)
  const recent = byUse(tabs)
  const visible = visibleTabs(tabs, count)
  const previous = recent.find((item) => item.path !== active)
  useLayoutEffect(() => {
    if (disabled || !restoreFocus.current) return
    const index = visible.findIndex((tab) => tab.path === restoreFocus.current)
    restoreFocus.current = undefined
    if (index >= 0)
      strip.current
        ?.querySelectorAll<HTMLButtonElement>('[data-reading-tab]')
        [index]?.focus({ preventScroll: true })
  }, [disabled, visible])
  useLayoutEffect(() => {
    const host = strip.current
    if (!host) return
    const size = () => {
      const width = host.clientWidth
      limit(width >= 825 ? 4 : width >= 524 ? 3 : width >= 284 ? 2 : 1)
    }
    const observer = new ResizeObserver(size)
    observer.observe(host)
    size()
    return () => observer.disconnect()
  }, [])
  function focus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const at =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? visible.length - 1
          : delta
            ? (index + delta + visible.length) % visible.length
            : -1
    if (at < 0) return
    event.preventDefault()
    event.stopPropagation()
    strip.current?.querySelectorAll<HTMLButtonElement>('[data-reading-tab]')[at]?.focus()
  }
  function item(tab: ReadingTab, index: number, list = false) {
    const file = tree.files.get(tab.path)
    const dirty = file?.choice.kind === 'draft'
    const current = tab.path === active
    const lines = !current && tab.place.state?.picked?.area.lines
    const last = lines ? '上次 ' + numbered(lines) : ''
    const title = [tab.path, dirty ? '未保存草稿' : '', last].filter(Boolean).join(' · ')
    return (
      <div key={tab.path} className="lypf-tab" data-current={current}>
        <button
          type="button"
          disabled={!file || disabled}
          data-reading-tab=""
          aria-pressed={current}
          aria-label={'切换到 ' + title}
          title={title}
          onKeyDown={list ? undefined : (e) => focus(e, index)}
          onClick={(event) => {
            if (!event.detail) restoreFocus.current = tab.path
            expand(false)
            select(tab.path)
          }}
        >
          {list && current && <Check size={15} aria-hidden />}
          {dirty && <i aria-hidden />}
          <bdi dir="ltr">{list ? tab.path : shortName(tab.path, tabs)}</bdi>
          {list && last && <small>{last}</small>}
        </button>
        <IconButton
          icon={X}
          label={'关闭预览 ' + tab.path}
          size={14}
          disabled={disabled}
          onClick={() => {
            if (current || tabs.length <= 2) expand(false)
            close(tab.path)
          }}
        />
      </div>
    )
  }
  return (
    <div className="lypf-tabs" ref={strip} role="group" aria-label="已打开的项目文件">
      {tabs.length > 1 && previous && (
        <IconButton
          icon={ArrowLeftRight}
          label={'回到上一个文件 · ' + previous.path}
          size={16}
          disabled={disabled}
          onClick={() => select(previous.path)}
        />
      )}
      {visible.map((tab, i) => item(tab, i))}
      {tabs.length > visible.length && (
        <button
          className="lypf-tabs-all"
          type="button"
          title="全部已打开文件"
          aria-label={'查看全部 ' + tabs.length + ' 个已打开文件'}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => expand(true)}
        >
          <Files size={15} />
          {tabs.length}
        </button>
      )}
      {all && (
        <Modal title={'打开的文件 · ' + tabs.length} extra="lypf-tab-picker" close={() => expand(false)}>
          <div className="lypf-tab-list">{recent.map((tab, i) => item(tab, i, true))}</div>
        </Modal>
      )}
    </div>
  )
}
