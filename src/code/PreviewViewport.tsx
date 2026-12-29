import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Hand, RotateCw } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'

export type Dimensions = { width: number; height: number }
const devices = {
  auto: { name: '随窗口', width: 360, height: 800 },
  phone: { name: '手机', width: 390, height: 844 },
  tablet: { name: '平板', width: 768, height: 1024 },
  desktop: { name: '桌面', width: 1366, height: 768 },
  custom: { name: '自定', width: 360, height: 800 },
}
type Device = keyof typeof devices
const zooms = [0, 'width', 25, 50, 75, 100, 125, 150, 200] as const
type Display = Dimensions & { device: Device; zoom: (typeof zooms)[number] }
const displayKey = 'ly.code.preview.display.v1'
const low = 200
const high = 3840
const percent = (scale: number) => (scale < 0.01 ? '<1%' : Math.round(scale * 100) + '%')
function valid({ width, height }: Dimensions) {
  return (
    [width, height].every((n) => Number.isInteger(n) && n >= low && n <= high) &&
    width * height <= 3840 * 2160
  )
}
function readPreferences(): Display {
  try {
    const { device, width, height, zoom } = JSON.parse(
      localStorage.getItem(displayKey) || 'null',
    ) as Display
    if (
      typeof device === 'string' &&
      Object.hasOwn(devices, device) &&
      valid({ width, height }) &&
      zooms.includes(zoom)
    )
      return { device, width, height, zoom }
  } catch {
    /* Device preferences are optional. */
  }
  return { device: 'auto', width: 360, height: 800, zoom: 0 }
}

function useDimensions() {
  const element = useRef<HTMLDivElement>(null)
  const [size, set] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const target = element.current!
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = target
      if (width && height)
        set((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    measure()
    return () => observer.disconnect()
  }, [])
  return { element, size }
}

export function useViewport() {
  const [display, change] = useState(readPreferences)
  const [panning, pan] = useState(false)
  // Measure the page independently of the inspector so opening a report
  // preserves the breakpoint it was measured at.
  const area = useDimensions()
  const stage = useDimensions()
  const auto = display.device === 'auto'
  const { width, height } = auto ? area.size : display
  const gap = auto ? 0 : area.size.height < 260 ? 8 : 24
  const availableWidth = Math.max(1, stage.size.width - gap)
  const availableHeight = Math.max(1, stage.size.height - gap)
  const fitWidth = Math.min(2, availableWidth / Math.max(1, width))
  const fit = Math.min(1, fitWidth, availableHeight / Math.max(1, height))
  const scale = display.zoom === 'width' ? fitWidth : display.zoom ? display.zoom / 100 : fit
  const overflow = width * scale > availableWidth + 1 || height * scale > availableHeight + 1
  useLayoutEffect(() => {
    stage.element.current?.scrollTo(0, 0)
    pan(false)
  }, [width, height, display.zoom, stage.element])
  useLayoutEffect(() => {
    if (!overflow) pan(false)
  }, [overflow])
  function update(value: Display) {
    change(value)
    try {
      localStorage.setItem(displayKey, JSON.stringify(value))
    } catch {
      /* Memory only. */
    }
  }
  return {
    area: area.element,
    stage: stage.element,
    stageSize: stage.size,
    gap,
    width,
    height,
    fit,
    fitWidth,
    scale,
    display,
    update,
    overflow,
    panning: panning && overflow,
    pan,
    ready: !!area.size.width && !!area.size.height,
  }
}
type Viewport = ReturnType<typeof useViewport>

function CustomSize({
  width,
  height,
  apply,
  close,
}: Dimensions & { apply: (size: Dimensions) => void; close: () => void }) {
  const [w, setWidth] = useState(String(width))
  const [h, setHeight] = useState(String(height))
  const size = { width: Number(w), height: Number(h) }
  const allowed = /^\d+$/.test(w) && /^\d+$/.test(h) && valid(size)
  return (
    <Modal
      small
      extra="lyv-dialog"
      title="自定视口"
      hint="使用 CSS 像素。切换尺寸会保留页面当前状态。"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" form="lyv-size" type="submit" disabled={!allowed}>
            应用尺寸
          </button>
        </>
      }
    >
      <form
        id="lyv-size"
        className="lyv-size"
        onSubmit={(event) => {
          event.preventDefault()
          if (allowed) apply(size)
        }}
      >
        <label>
          宽度
          <input
            inputMode="numeric"
            autoFocus
            maxLength={4}
            value={w}
            onChange={(event) => setWidth(event.target.value)}
          />
        </label>
        <span>×</span>
        <label>
          高度
          <input
            inputMode="numeric"
            maxLength={4}
            value={h}
            onChange={(event) => setHeight(event.target.value)}
          />
        </label>
      </form>
      <p className={allowed ? 'footnote' : 'lyc-error'}>
        宽高各 {low}–{high}，总面积上限为 3840 × 2160。
      </p>
      <div className="lyv-examples">
        {[
          [360, 800],
          [414, 896],
          [820, 1180],
          [1440, 900],
        ].map(([a, b]) => (
          <button
            key={a}
            className="lyc-button"
            onClick={() => {
              setWidth(String(a))
              setHeight(String(b))
            }}
          >
            {a} × {b}
          </button>
        ))}
      </div>
    </Modal>
  )
}

export function ViewportControls({ view, stopPicking }: { view: Viewport; stopPicking: () => void }) {
  const [custom, adjust] = useState(false)
  const { width, height, fit, fitWidth, display, update } = view
  function select(device: Device) {
    if (device === 'custom') {
      adjust(true)
      return
    }
    const { width, height } = devices[device]
    update({ device, width, height, zoom: display.zoom })
  }
  const rotating = display.device === 'auto' ? 'custom' : display.device
  return (
    <div className="lyv-device">
      <select
        aria-label="预览设备"
        value={display.device}
        onChange={(e) => select(e.target.value as Device)}
      >
        {Object.entries(devices).map(([key, entry]) => (
          <option key={key} value={key}>
            {entry.name}
          </option>
        ))}
      </select>
      <button
        className="lyv-dimensions"
        aria-label="自定视口宽高"
        title="自定视口宽高（CSS 像素）"
        onClick={() => adjust(true)}
      >
        {width} × {height}
      </button>
      <IconButton
        label="旋转视口"
        icon={RotateCw}
        size={16}
        disabled={!valid({ width, height })}
        onClick={() => update({ ...display, device: rotating, width: height, height: width })}
      />
      <select
        aria-label="预览缩放"
        title="100% 为实际尺寸"
        value={display.zoom}
        onChange={(e) => update({ ...display, zoom: zooms.find((n) => String(n) === e.target.value) ?? 0 })}
      >
        {zooms.map((n) => (
          <option key={n} value={n}>
            {n === 0
              ? '整页 ' + percent(fit)
              : n === 'width'
                ? '适宽 ' + percent(fitWidth)
                : n === 100
                  ? '实际 100%'
                  : n + '%'}
          </option>
        ))}
      </select>
      {view.overflow && (
        <IconButton
          label={view.panning ? '退出抓手' : '抓手移动'}
          size={16}
          icon={Hand}
          active={view.panning}
          onClick={() => {
            stopPicking()
            view.pan(!view.panning)
          }}
        />
      )}
      {custom && (
        <CustomSize
          width={width}
          height={height}
          close={() => adjust(false)}
          apply={(size) => {
            adjust(false)
            update({ ...display, device: 'custom', ...size })
          }}
        />
      )}
    </div>
  )
}

export function PreviewViewport({
  view,
  frame,
  outline,
}: {
  view: Viewport
  frame: RefObject<HTMLIFrameElement | null>
  outline: RefObject<HTMLDivElement | null>
}) {
  const { width, height, scale, stage } = view
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  return (
    <div
      className="lyv-stage"
      style={{ padding: view.gap / 2 }}
      data-width-fit={view.display.zoom === 'width'}
      ref={stage}
      role="region"
      tabIndex={view.overflow ? 0 : -1}
      aria-label="预览画布"
    >
      <div className="lyv-paper" style={{ width: width * scale, height: height * scale }}>
        <div className="lyv-device-view" style={{ width, height, transform: 'scale(' + scale + ')' }}>
          <iframe
            ref={frame}
            title="隔离网页预览"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            style={{ pointerEvents: view.panning ? 'none' : undefined }}
          />
          <div ref={outline} className="lyv-outline" style={{ borderWidth: Math.min(16, 2 / scale) }} />
          {view.panning && (
            <div
              className="lyv-grab"
              onPointerDown={(event) => {
                const node = stage.current
                if (!node || !event.isPrimary) return
                event.preventDefault()
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = {
                  id: event.pointerId,
                  x: event.clientX + node.scrollLeft,
                  y: event.clientY + node.scrollTop,
                }
              }}
              onPointerMove={(event) => {
                const start = drag.current
                if (start?.id === event.pointerId)
                  stage.current?.scrollTo(start.x - event.clientX, start.y - event.clientY)
              }}
              onLostPointerCapture={() => {
                drag.current = null
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
