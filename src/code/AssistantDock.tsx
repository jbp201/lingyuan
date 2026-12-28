import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'

export type RenderAssistant = (
  close: () => void,
  onManageContext?: () => void,
  contextCount?: number,
) => ReactNode
const desktopKey = 'ly.code.assistant.desktop'
const mobileKey = 'ly.code.assistant.mobile'
const widthKey = 'ly.code.assistant.width'
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(n, low))

export function useAssistantDock(
  root: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  trigger?: string,
) {
  const [area, resize] = useState(0)
  const [mobile, fullscreen] = useState(() => localStorage.getItem(mobileKey) === '1')
  const [preferred, remember] = useState(() => localStorage.getItem(desktopKey))
  const [pixels, setWidth] = useState(() => Number(localStorage.getItem(widthKey)) || 0)
  const narrow = area < 860
  const visible =
    enabled && area > 0 && (narrow ? mobile : preferred === null ? area >= 1120 : preferred === '1')
  const maximum = Math.min(760, Math.max(320, area - 380))
  const width = clamp(pixels || Math.round(area * 0.36), 320, maximum)
  useLayoutEffect(() => {
    const pane = root.current
    if (!pane) return
    const measure = () => resize(pane.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    measure()
    return () => observer.disconnect()
  }, [root])
  const toggle = useCallback(
    (next: boolean) => {
      if (!enabled) return
      const compact = (root.current?.clientWidth ?? 0) < 860
      localStorage.setItem(compact ? mobileKey : desktopKey, next ? '1' : '0')
      if (compact) fullscreen(next)
      else remember(next ? '1' : '0')
    },
    [root, enabled],
  )
  const close = useCallback(() => toggle(false), [toggle])
  useEffect(() => {
    if (trigger) toggle(true)
  }, [trigger, toggle])
  const change = useCallback(
    (size: number, persist = false) => {
      const next = clamp(Math.round(size), 320, maximum)
      setWidth(next)
      if (persist) localStorage.setItem(widthKey, String(next))
    },
    [maximum],
  )
  return { visible, narrow, width, maximum, toggle, close, change }
}

type Props = Pick<
  ReturnType<typeof useAssistantDock>,
  'visible' | 'narrow' | 'width' | 'maximum' | 'change' | 'close'
> & { render: RenderAssistant; onManageContext?: () => void; contextCount?: number }
export const AssistantDock = memo(function AssistantDock({
  render,
  onManageContext,
  contextCount,
  close,
  visible,
  narrow,
  width,
  maximum,
  change,
}: Props) {
  const rail = useRef<HTMLDivElement>(null)
  const [opened, keep] = useState(visible)
  useEffect(() => {
    if (visible) keep(true)
  }, [visible])
  if (!opened && !visible) return null
  function at(x: number) {
    return (rail.current?.parentElement?.getBoundingClientRect().right ?? x) - x
  }
  return (
    <>
      {visible && !narrow && (
        <div
          role="separator"
          aria-label="调整助手宽度"
          tabIndex={0}
          ref={rail}
          className="lyc-split"
          aria-orientation="vertical"
          aria-valuenow={width}
          aria-valuemin={320}
          aria-valuemax={maximum}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) change(at(event.clientX))
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
              change(at(event.clientX), true)
            }
          }}
          onDoubleClick={() => change(410, true)}
          onKeyDown={(event) => {
            const size = (
              { ArrowLeft: width + 24, ArrowRight: width - 24, Home: 320, End: maximum } as Record<
                string,
                number
              >
            )[event.key]
            if (size) {
              event.preventDefault()
              change(size, true)
            }
          }}
        />
      )}
      <aside
        hidden={!visible}
        aria-label="灵元项目助手"
        className="lyc-assistant"
        data-mobile={narrow}
        style={{ width: narrow ? '100%' : width }}
      >
        {render(close, onManageContext, contextCount)}
      </aside>
    </>
  )
})
