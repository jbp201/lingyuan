import { Maximize2, Minimize2 } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ui, useStoreStatus } from '../../core/app'
import { isDesktop } from '../../platform'
import { DraftSize } from '../../desktop-input/draft-size'
import './area.css'

const compactLimit = 164
function atEnd(area: HTMLTextAreaElement) {
  return (
    area.scrollTop + area.clientHeight >= area.scrollHeight - 1 &&
    (area.scrollTop > 0 || (document.activeElement === area && area.selectionStart === area.value.length))
  )
}

// Measure the actual panel, including attachments, task controls and insets.
// Android adjustResize already subtracts the keyboard from the page.
function room(area: HTMLTextAreaElement) {
  const dock = area.closest<HTMLElement>('.compose-dock, .ly-phone-dock, .ly-start-main')
  const page = area.closest<HTMLElement>('.page-content')?.clientHeight || window.innerHeight
  const wide = dock?.matches('.ly-start-main')
  const reserve = dock?.matches('.ly-phone-dock') ? 16 : wide ? 60 : Math.min(60, Math.max(4, page - 310))
  const used = dock ? dock.offsetHeight - area.offsetHeight : 120
  return Math.floor(Math.min(page - used - reserve, page * (wide ? 0.58 : 0.7), 620))
}

export function useDraftArea(
  field: RefObject<HTMLTextAreaElement | null>,
  draft: string,
  thread: string | undefined,
  covered: boolean,
) {
  const id = useId()
  const owner = useStoreStatus((s) => s.scope)
  const control = useRef<HTMLButtonElement>(null)
  const [expanded, expand] = useState(false)
  const [size] = useState(() => (isDesktop ? new DraftSize() : undefined))
  useLayoutEffect(() => () => size?.reset(), [size, thread, owner, draft, field])
  const keepEnd = useRef(false)
  const resize = useCallback(
    (value: boolean) => {
      // Compact CSS can shrink the textarea before layout effects see its previous scroll position.
      keepEnd.current = !!field.current && atEnd(field.current)
      if (field.current) size?.before(field.current, value, keepEnd.current)
      expand(value)
    },
    [field, size],
  )
  const [long, more] = useState(false)
  const writing = expanded && !!draft
  useLayoutEffect(() => expand(false), [thread, owner, !!draft, field])

  // Leave the same textarea, value, selection and native undo stack in place.
  // While expanded there is no need to collapse and measure on every input.
  const fit = useCallback(() => {
    const area = field.current
    if (!area?.isConnected || !area.clientWidth) return
    if (size?.animating()) return
    const last = keepEnd.current || atEnd(area)
    keepEnd.current = false
    if (writing) {
      area.style.height = Math.max(28, room(area)) + 'px'
    } else {
      if (area.style.height !== compactLimit + 'px' || area.scrollHeight <= area.clientHeight + 1) {
        area.style.height = '1px'
        area.style.height = Math.min(area.scrollHeight, compactLimit) + 'px'
      }
      more(
        !!area.value && area.scrollHeight > area.clientHeight + 1 && room(area) >= area.clientHeight + 20,
      )
    }
    if (!size?.after(area) && last) area.scrollTop = area.scrollHeight
  }, [field, writing, size])
  useLayoutEffect(fit, [fit, writing ? '' : draft])
  useLayoutEffect(() => {
    const area = field.current
    if (!area) return
    const observer = new ResizeObserver(fit)
    observer.observe(area)
    const dock = area.closest('.compose-dock, .ly-phone-dock, .ly-start-main')
    if (dock) observer.observe(dock)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [field, fit])

  useEffect(() => {
    if (!writing || covered) return
    const dismiss = (event: Event) => {
      const state = ui()
      if (
        event.defaultPrevented ||
        state.activeDialog ||
        state.sidebar ||
        state.search ||
        document.querySelector('dialog[open]')
      )
        return
      event.preventDefault()
      resize(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.repeat ||
        e.altKey ||
        e.shiftKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target !== field.current && e.target !== control.current)
      )
        return
      dismiss(e)
      // The first Escape should only collapse the field, never arm task cancellation.
      if (e.defaultPrevented) e.stopPropagation()
    }
    window.addEventListener('lingyuan:back', dismiss)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('lingyuan:back', dismiss)
      window.removeEventListener('keydown', escape, true)
    }
  }, [covered, field, writing, resize])

  const title = writing ? '收起输入框' : '展开输入框'
  const Icon = writing ? Minimize2 : Maximize2
  return {
    id,
    button: (writing || long) && (
      <div className="ly-draft-size" data-expanded={writing}>
        <button
          type="button"
          ref={control}
          title={title}
          aria-label={title}
          aria-expanded={writing}
          aria-controls={id}
          onPointerDown={(e) => {
            if (field.current === document.activeElement) e.preventDefault()
          }}
          onClick={() => resize(!writing)}
        >
          <Icon size={17} aria-hidden />
        </button>
      </div>
    ),
  }
}
