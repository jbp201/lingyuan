import { useEffect, useRef, useState, type RefObject } from 'react'
import { ChevronRight, Maximize2, ZoomIn } from 'lucide-react'
import { Spinner } from '../../ui/primitives'
import { useMedia } from '../../ui/media'
import { pageSize, type Entry, type Job } from './model'
import { draw } from './reader'
import { difference, fraction, thresholds, type Deltas, type Sensitivity } from './pixels'
import Words from './Words'

const modes = { both: '并排', old: '旧版', next: '新版', mask: '差异图', text: '文字增删' }
export type Mode = keyof typeof modes
type Picture = 'old' | 'next' | 'mask'
type Canvas = RefObject<HTMLCanvasElement | null>
type Delta = { threshold: Sensitivity; value?: Deltas; error?: string }
type ViewProps = { job: Job; entry: Entry; choice: Mode; change: (mode: Mode) => void }
export default function View({ job, entry, choice, change }: ViewProps) {
  const old = useRef<HTMLCanvasElement>(null),
    next = useRef<HTMLCanvasElement>(null),
    mask = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const scroll = useRef([0, 0])
  const mobile = useMedia('(max-width:760px)')
  const { a, b } = entry
  const [zoom, scale] = useState(false)
  const [issues, ready] = useState<string[]>()
  const [loading, retry] = useState(0)
  const [sensitivity, adjust] = useState<Sensitivity>('normal')
  const [delta, setDelta] = useState<Delta>()
  const [active, jump] = useState(-1)
  const single = !(a && b)
  const mode: Mode =
    choice === 'text' ? 'text' : !a ? 'next' : !b ? 'old' : mobile && choice === 'both' ? 'next' : choice
  const options = (Object.keys(modes) as Mode[]).filter(
    (m) =>
      m === 'text' ||
      (m === 'old' && a) ||
      (m === 'next' && b) ||
      (!single && (m === 'mask' || (m === 'both' && !mobile))),
  )
  const result = delta?.threshold === sensitivity ? delta : undefined
  const band = active >= 0 && result?.value?.bands[active]
  const maxWidth = Math.max(a?.w || 0, b?.w || 0, 1)
  const long = Math.max(maxWidth, a?.h || 0, b?.h || 0, 1)
  const allowOverlay = mode === 'mask' && !!issues && !issues.length

  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller
    const errors: string[] = []
    const canvases = [old.current, next.current, mask.current]
    ready(undefined)
    setDelta(undefined)
    async function load(leaf: Entry['a'], canvas: Canvas, side: 'old' | 'next') {
      if (!leaf || !canvas.current) return
      try {
        signal.throwIfAborted()
        if (!leaf.w || !leaf.h) throw Error()
        const page = await job[side].doc.getPage(leaf.n)
        try {
          await draw(page, canvas.current, job.cap.proof / long, signal)
        } finally {
          page.cleanup()
        }
      } catch {
        errors.push(side === 'old' ? '旧版' : '新版')
      }
    }
    void (async () => {
      await load(a, old, 'old')
      if (signal.aborted) return
      await load(b, next, 'next')
      if (!signal.aborted) ready(errors)
    })()
    return () => {
      controller.abort()
      for (const c of canvases) if (c) c.width = c.height = 1
    }
  }, [job, a, b, loading, long])
  useEffect(() => {
    if (!allowOverlay || result || !old.current || !next.current || !mask.current) return
    const controller = new AbortController(),
      { signal } = controller
    jump(-1)
    void difference(old.current, next.current, mask.current, thresholds[sensitivity], signal)
      .then((value) => {
        if (!signal.aborted) setDelta({ threshold: sensitivity, value })
      })
      .catch(() => {
        if (!signal.aborted)
          setDelta({ threshold: sensitivity, error: '本页差异图生成失败，请切换原页核对。' })
      })
    return () => controller.abort()
  }, [allowOverlay, result, sensitivity])
  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      const pan = root.current?.querySelectorAll<HTMLElement>('.lypc-paper:not([hidden]) .lypc-pan')
      if (!pan) return
      for (const box of pan) {
        if (!zoom) {
          box.scrollTo(0, 0)
          continue
        }
        if (mode === 'mask' && band && result?.value) {
          const m = result.value
          box.scrollTo(
            ((band.l + band.r) / (2 * m.w)) * box.scrollWidth - box.clientWidth / 2,
            ((band.t + band.b) / (2 * m.h)) * box.scrollHeight - box.clientHeight / 2,
          )
        } else box.scrollTo(scroll.current[0], scroll.current[1])
      }
    })
    return () => cancelAnimationFrame(handle)
  }, [mode, zoom, band, issues, result])
  const sync = (box: HTMLDivElement) => {
    if (!zoom || !box.clientWidth) return
    const { scrollTop: y, scrollLeft: x } = box
    scroll.current = [x, y]
    if (mode === 'both')
      for (const el of root.current?.querySelectorAll<HTMLElement>('.lypc-paper:not([hidden]) .lypc-pan') ??
        []) {
        if (el !== box && (el.scrollLeft !== x || el.scrollTop !== y)) el.scrollTo(x, y)
      }
  }
  function figure(name: Picture, ref: Canvas) {
    const leaf = name === 'old' ? a : b
    if (!leaf || (name === 'mask' && single)) return null
    const visible = mode === name || (mode === 'both' && name !== 'mask')
    const title =
      name === 'mask' ? '旧新版画面差异' : (name === 'old' ? '旧版' : '新版') + ' · 第 ' + leaf.n + ' 页'
    const broken =
      issues?.includes(name === 'old' ? '旧版' : '新版') || (name === 'mask' && !!issues?.length)
    const size = name === 'mask' ? maxWidth : leaf.w
    const width = (mobile ? 850 : 1150) * Math.min(1, size / maxWidth)
    return (
      <figure hidden={!visible} className="lypc-paper" key={name} data-kind={name}>
        {name !== 'mask' && (
          <figcaption>
            <b>{title}</b>
            <small>
              {pageSize(leaf)}
              {!leaf.text ? ' · 无提取文字' : ''}
            </small>
          </figcaption>
        )}
        <div className="lypc-pan" data-zoom={zoom} onScroll={(e) => sync(e.currentTarget)}>
          <canvas
            aria-label={title}
            ref={ref}
            hidden={!issues || broken || (name === 'mask' && !result?.value)}
            style={zoom ? { width } : undefined}
          />
          {broken ? (
            <div className="lypc-cover">
              原页未能显示。
              <button className="text-btn" onClick={() => retry(loading + 1)}>
                重试
              </button>
            </div>
          ) : name === 'mask' && result?.error ? (
            <div className="lypc-cover">{result.error}</div>
          ) : (
            (!issues || (name === 'mask' && !result)) && (
              <div className="lypc-cover">
                <Spinner />
                正在显示原页…
              </div>
            )
          )}
        </div>
      </figure>
    )
  }
  return (
    <section className="lypc-view" ref={root}>
      <div className="lypc-display">
        <nav className="lypc-switch" aria-label="核对方式">
          {options.map((m) => (
            <button key={m} onClick={() => change(m)} aria-pressed={m === mode}>
              {modes[m]}
            </button>
          ))}
        </nav>
        {mode !== 'text' && (
          <button
            className="lypc-icon"
            aria-label={zoom ? '适配页面' : '放大页面'}
            onClick={() => {
              if (zoom) {
                jump(-1)
                scroll.current = [0, 0]
              }
              scale(!zoom)
            }}
          >
            {zoom ? <Maximize2 size={16} /> : <ZoomIn size={16} />}
          </button>
        )}
      </div>
      <div className="lypc-papers" hidden={mode === 'text'} data-pair={mode === 'both'}>
        {figure('old', old)}
        {figure('next', next)}
        {figure('mask', mask)}
      </div>
      {mode === 'text' ? (
        <Words entry={entry} />
      ) : mode === 'mask' ? (
        <div className="lypc-legend">
          <div>
            <span className="lypc-old">旧版较深</span>
            <span className="lypc-new">新版较深</span>
            <span className="lypc-color">颜色变化</span>
            <select
              aria-label="像素灵敏度"
              value={sensitivity}
              onChange={(e) => {
                jump(-1)
                setDelta(undefined)
                adjust(e.target.value as Sensitivity)
              }}
            >
              <option value="normal">常规</option>
              <option value="exact">细微</option>
              <option value="strong">明显</option>
            </select>
            {!!result?.value?.bands.length && (
              <button
                className="text-btn"
                onClick={() => {
                  scale(true)
                  jump((active + 1) % result.value!.bands.length)
                }}
              >
                {active >= 0 ? active + 1 + ' / ' + result.value.bands.length : '定位差异'}
                <ChevronRight size={13} />
              </button>
            )}
          </div>
          <small>
            {result?.value ? '着色 ' + fraction(result.value) + '。' : ''}按纸面左上角对齐。阈值{' '}
            {thresholds[sensitivity]} / 255，分辨率和扫描偏移均会影响着色。
          </small>
        </div>
      ) : null}
    </section>
  )
}
