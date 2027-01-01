import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { show, ui, useUI } from '../core/app'
import { isDesktop } from '../platform'
import { useMedia } from '../ui/media'

const narrowKey = 'ly.slim.narrow'

function initialNarrow() {
  // Honour a previous explicit choice. New desktop installs leave the reading column room.
  return isDesktop && (localStorage.getItem(narrowKey) ?? localStorage.getItem('ly.slim')) !== '0'
}

function reserved(event: KeyboardEvent) {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest(
      'input, select, textarea:not([data-composer]), [contenteditable]:not([contenteditable="false"]), .cm-editor, .xterm, [role="textbox"]:not([data-composer])',
    )
  )
    return true
  const screen = ui()
  return !!(screen.search || screen.activeDialog || document.querySelector('dialog[open]'))
}

export function useRail() {
  const saved = useUI((s) => s.compact)
  const wide = useMedia('(min-width:761px)')
  const small = useMedia('(max-width:1040px)')
  const desktop = isDesktop && wide
  const narrow = desktop && small
  const [smallRail, setSmallRail] = useState(initialNarrow)
  const compact = narrow ? smallRail : saved
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => {
    if (panel.current?.matches(':popover-open')) panel.current.hidePopover()
  }, [])
  const toggle = useCallback(() => {
    if (!wide) {
      show({ sidebar: false })
      return
    }
    if (narrow) {
      localStorage.setItem(narrowKey, compact ? '0' : '1')
      setSmallRail(!compact)
    } else {
      // Import the legacy preference only once, before changing the wide layout.
      if (isDesktop && localStorage.getItem(narrowKey) === null)
        localStorage.setItem(narrowKey, smallRail ? '1' : '0')
      localStorage.setItem('ly.slim', compact ? '0' : '1')
      show({ compact: !compact })
    }
  }, [wide, narrow, compact, smallRail])

  useEffect(() => {
    if (!desktop) return
    const press = (event: KeyboardEvent) => {
      if (
        !event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey ||
        event.key.toLowerCase() !== 'b' ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.repeat ||
        reserved(event)
      )
        return
      event.preventDefault()
      if (document.activeElement?.closest('.ly-rail-groups, .ly-rail-jump'))
        toggleButton.current?.focus({ preventScroll: true })
      toggle()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [desktop, toggle])

  return { compact, desktop, toggle, toggleButton, id, panel, dismiss }
}

export type Rail = ReturnType<typeof useRail>
