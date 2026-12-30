import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { LoaderCircle, Terminal } from 'lucide-react'
import type { CodeWorkspace } from '../workspace'
import type { DockBounds, DockState, TerminalDock } from './contracts'
import { useTerminalQuote } from './useTerminalQuote'
import './dock.css'

type Props = { api: TerminalDock; lease: string; covered: boolean }
function Anchor({ api, lease, covered }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [height, resize] = useState<number>()
  const [dragging, drag] = useState(false)
  const pointer = useRef<{ id: number; y: number; height: number } | undefined>(undefined)
  const change = (n: number) => {
    const parent = host.current?.parentElement?.parentElement
    const max = Math.max(118, Math.floor((parent?.clientHeight || 790) * 0.72))
    resize(Math.max(118, Math.min(max, Math.round(n))))
  }
  useLayoutEffect(() => {
    const node = host.current
    if (!node) return
    let last = '',
      frame = 0
    function place() {
      frame = 0
      const box = node!.getBoundingClientRect()
      const dark =
        document.documentElement.dataset.theme === 'dark' ||
        getComputedStyle(document.documentElement).colorScheme === 'dark'
      const visibleArea = () =>
        [
          [0.5, 0.5],
          [0.025, 0.06],
          [0.975, 0.06],
          [0.025, 0.94],
          [0.975, 0.94],
        ].every(([x, y]) => {
          const point = document.elementFromPoint(box.x + box.width * x, box.y + box.height * y)
          return !!point && node!.contains(point)
        })
      const shown =
        !covered &&
        !dragging &&
        document.visibilityState === 'visible' &&
        box.width > 0 &&
        box.height > 0 &&
        !node!.closest('[inert]') &&
        !document.querySelector('dialog[open]') &&
        visibleArea()
      const rect: DockBounds | null = shown
        ? { x: box.x, y: box.y, width: box.width, height: box.height, dark }
        : null
      const next = JSON.stringify(rect)
      if (next !== last) {
        last = next
        api.place(lease, rect)
      }
    }
    function queue() {
      if (frame) return
      frame = requestAnimationFrame(place)
    }
    function immediate() {
      cancelAnimationFrame(frame)
      place()
    }
    const watch = new ResizeObserver(queue)
    watch.observe(node)
    const masks = new MutationObserver((mutations) => {
      if (mutations.some((item) => item.attributeName === 'open')) immediate()
      else queue()
    })
    masks.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['open', 'hidden', 'inert', 'data-theme'],
      subtree: true,
      childList: true,
    })
    window.addEventListener('resize', queue)
    window.addEventListener('scroll', queue, true)
    document.addEventListener('visibilitychange', immediate)
    place()
    return () => {
      watch.disconnect()
      masks.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', queue)
      window.removeEventListener('scroll', queue, true)
      document.removeEventListener('visibilitychange', immediate)
      api.place(lease, null)
    }
  }, [api, lease, covered, dragging])
  return (
    <div className="lyt-dock" style={{ height }} data-dragging={dragging}>
      <div
        className="lyt-splitter"
        role="separator"
        aria-label="调整终端高度"
        aria-orientation="horizontal"
        tabIndex={0}
        title="拖动调整高度，双击恢复"
        onDoubleClick={() => resize(undefined)}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home'].includes(event.key)) return
          event.preventDefault()
          if (event.key === 'Home') resize(undefined)
          else
            change(
              (event.currentTarget.parentElement?.clientHeight ?? 210) +
                (event.key === 'ArrowUp' ? 22 : -22),
            )
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          pointer.current = {
            id: event.pointerId,
            y: event.clientY,
            height: event.currentTarget.parentElement!.clientHeight,
          }
          drag(true)
        }}
        onPointerMove={(event) => {
          const start = pointer.current
          if (start?.id === event.pointerId) change(start.height + start.y - event.clientY)
        }}
        onLostPointerCapture={() => {
          pointer.current = undefined
          drag(false)
        }}
      />
      <div className="lyt-anchor" ref={host}>
        <span>{dragging ? '调整本机终端高度' : '本机终端'}</span>
      </div>
    </div>
  )
}

/** The dock never receives a terminal stream or input function. A separate
 * one-way receiver handles only text reviewed in the isolated terminal. */
export function useLocalTerminal(
  workspace: CodeWorkspace,
  main: RefObject<HTMLDivElement | null>,
  covered: boolean,
) {
  const lease = workspace.project?.kind === 'desktop' ? workspace.project.lease : ''
  const api = lease && workspace.desktop ? window.lingyuan?.terminal : undefined
  const [show, display] = useState(false)
  useTerminalQuote(workspace, main, api, lease, show && !covered)
  const [starting, wait] = useState(false)
  const [state, set] = useState<DockState>()
  const live = useRef(false)
  const pending = useRef(false)
  const hide = useCallback(() => display(false), [])
  const toggle = useCallback(async () => {
    if (!api || pending.current) return
    if (show) {
      hide()
      return
    }
    pending.current = true
    wait(true)
    try {
      const permitted = await api.open(lease)
      if (permitted && live.current && workspace.project?.lease === lease) display(true)
    } catch {
      if (live.current) workspace.notice(Error('无法打开本机终端，请确认项目授权和 Windows 组件后重试。'))
    } finally {
      pending.current = false
      if (live.current) wait(false)
    }
  }, [show, api, lease, workspace, hide])
  useEffect(() => {
    if (!api) return
    live.current = true
    const read = (value: DockState) => {
      if (!live.current || value.lease !== lease) return
      set(value)
      if (value.collapsed) hide()
    }
    const off = api.listen(read)
    void api.status(lease).then(read, () => {})
    return () => {
      live.current = false
      off()
      api.place(lease, null)
    }
  }, [api, lease, hide])
  useEffect(() => {
    if (!api) return
    function onKey(event: KeyboardEvent) {
      if (
        !event.isTrusted ||
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        !event.ctrlKey ||
        event.shiftKey ||
        event.metaKey ||
        event.altKey ||
        event.code !== 'Backquote' ||
        !main.current?.getClientRects().length ||
        document.querySelector('dialog[open]') ||
        covered
      )
        return
      event.preventDefault()
      event.stopPropagation()
      void toggle()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [api, toggle, covered, main])
  const amount = state?.lease === lease ? state.tabs : 0
  const visible = !!api && show
  const button = api && (
    <button
      type="button"
      className="lyc-button lyt-toggle"
      disabled={starting || covered}
      aria-label={show ? '收起本机终端' : '打开本机终端'}
      aria-pressed={show}
      title={
        '本机终端 · Ctrl+' +
        String.fromCharCode(96) +
        (state?.running ? ' · ' + state.running + ' 个运行中' : '')
      }
      onClick={(event) => {
        if (event.nativeEvent.isTrusted) void toggle()
      }}
    >
      {starting ? <LoaderCircle className="spin" /> : <Terminal />}终端
      {amount > 0 && <span aria-label={amount + ' 个终端标签'}>{amount}</span>}
    </button>
  )
  return {
    visible,
    hide,
    button,
    view: api && show ? <Anchor api={api} lease={lease} covered={covered} /> : null,
  }
}
