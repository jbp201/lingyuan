import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import type { Source } from './files'
import { titleOf } from './files'
import { scope, toast, warn } from '../core/app'
import { checkVector, svgNamespace } from './vector-check'
import './vector-preview.css'

// No scripts, navigation, requests, forms, external images or plug-ins. The
// outer page uses the timeline APIs on this isolated, non-interactive view.
const blank =
  "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'\"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body data-ly-drawing></body></html>"

function controllable(root?: SVGSVGElement) {
  if (!root || typeof SVGSVGElement === 'undefined') return false
  if (
    !root.hasAttribute('viewBox') &&
    !['width', 'height'].every((k) => /^\d+(?:\.\d+)?(?:px)?$/u.test(root.getAttribute(k) ?? ''))
  )
    return false
  const elements = root.querySelectorAll('*')
  if (elements.length > 6000) return false
  for (const el of [root, ...elements]) {
    if (
      el.namespaceURI !== svgNamespace ||
      /^(?:script|foreignObject|a|iframe|object|image|feImage|audio|video|handler|discard)$/iu.test(
        el.localName,
      )
    )
      return false
    if (el.localName === 'style' && /@import|@font-face|url\(\s*['"]?[^#'"\s]/iu.test(el.textContent || ''))
      return false
    for (const attr of el.attributes) {
      if (/^on|^(?:base|tabindex|accesskey|autofocus)$/iu.test(attr.localName)) return false
      if (attr.localName === 'href' && !/^#[^\s]+$/u.test(attr.value)) return false
      if (attr.localName === 'attributeName' && /href|^on|base|style|tabindex|accesskey/iu.test(attr.value))
        return false
    }
  }
  return true
}

type Motion = { root: SVGSVGElement; doc: Document }
function pictureRatio(root: SVGSVGElement | undefined) {
  if (!root) return 1.5
  const box = root.viewBox?.baseVal
  if (box?.width > 0 && box.height > 0) return box.width / box.height
  const width = parseFloat(root.getAttribute('width') ?? '')
  const height = parseFloat(root.getAttribute('height') ?? '')
  return Number.isFinite(width / height) && width > 0 && height > 0 ? width / height : 1.5
}

function timelineEnd(root: SVGSVGElement) {
  let end = 10
  for (const el of root.querySelectorAll('animate,animateMotion,animateTransform,set')) {
    const length = /^(\d+(?:\.\d+)?)(?:s)?$/.exec(el.getAttribute('dur') || '')
    if (length) end = Math.max(end, Math.min(120, Math.ceil(Number(length[1]))))
  }
  for (const a of root.ownerDocument.getAnimations()) {
    const duration = a.effect?.getTiming().duration
    if (typeof duration === 'number' && Number.isFinite(duration))
      end = Math.max(end, Math.min(120, Math.ceil(duration / 1000)))
  }
  return end
}
function setPlayback(motion: Motion, play: boolean, seek?: number) {
  const { root, doc } = motion
  if (!play) root.pauseAnimations()
  if (seek !== undefined) root.setCurrentTime(seek)
  for (const a of doc.getAnimations()) {
    if (seek !== undefined) a.currentTime = seek * 1000
    if (!play) a.pause()
    else if (a.playState === 'paused') a.play()
  }
  if (play) root.unpauseAnimations()
  return Math.max(0, root.getCurrentTime())
}

export default function VectorPreview({ file, source }: { file: Source; source: () => void }) {
  const check = useMemo(() => checkVector(file.text), [file.text])
  const supports = useMemo(() => check.animated && controllable(check.root), [check])
  const [url, setUrl] = useState('')
  const [broken, fail] = useState(false)
  const [wide, enlarge] = useState(false)
  const [ready, loaded] = useState(false)
  const [save, saving] = useState(false)
  const [running, run] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [at, position] = useState(0)
  const [end, duration] = useState(10)
  const view = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = view.current
    if (!panel) return
    panel.scrollLeft = wide ? (panel.scrollWidth - panel.clientWidth) / 2 : 0
    panel.scrollTop = wide ? (panel.scrollHeight - panel.clientHeight) / 2 : 0
  }, [wide])
  const player = useRef<Motion | null>(null)
  useEffect(() => {
    const href = URL.createObjectURL(new Blob([check.text], { type: 'image/svg+xml' }))
    setUrl(href)
    return () => URL.revokeObjectURL(href)
  }, [check.text])
  function load(frame: HTMLIFrameElement) {
    if (!check.root || !supports) return
    const doc = frame.contentDocument
    if (!doc?.body?.hasAttribute('data-ly-drawing')) return
    try {
      const node = doc.importNode(check.root, true)
      if (!node.hasAttribute('viewBox'))
        node.setAttribute(
          'viewBox',
          '0 0 ' + parseFloat(node.getAttribute('width')!) + ' ' + parseFloat(node.getAttribute('height')!),
        )
      node.style.setProperty('width', '100%', 'important')
      node.style.setProperty('height', '100%', 'important')
      node.style.setProperty('display', 'block', 'important')
      node.style.setProperty('overflow', 'hidden', 'important')
      doc.body.replaceChildren(node)
      player.current = { root: node, doc }
      position(setPlayback(player.current, running, 0))
      duration(timelineEnd(node))
      loaded(true)
    } catch {
      player.current = null
      doc.body.replaceChildren()
      loaded(false)
    }
  }
  function move(play: boolean, seek?: number) {
    if (!player.current) return
    const time = setPlayback(player.current, play, seek)
    if (!play && seek === undefined) duration((last) => Math.max(last, Math.ceil(time / 10) * 10))
    position(time)
    run(play)
  }
  async function saveRepair() {
    if (save) return
    const owner = scope()
    saving(true)
    try {
      const { saveToFolder } = await import('../folders/delivery')
      if (owner !== scope()) return
      const name = titleOf(file.path).replace(/\.svg$/iu, '-修复.svg')
      const entry = await saveToFolder(
        undefined,
        name,
        'image/svg+xml',
        new TextEncoder().encode(check.text),
      )
      if (entry && scope() === owner) toast('已保存 ' + entry.name)
    } catch (e) {
      if (scope() === owner) warn(e)
    } finally {
      saving(false)
    }
  }
  if ((broken || check.error) && !ready)
    return (
      <div className="ly-vector-error" role="status">
        <strong>暂时无法显示 SVG</strong>
        <p>{check.error || '请检查文件是否完整，以及画布尺寸是否正确。'}</p>
        <button type="button" className="text-btn" onClick={source}>
          检查源码
        </button>
      </div>
    )
  return (
    <div
      className="ly-vector"
      data-zoom={wide}
      style={{ '--ly-ratio': pictureRatio(check.root) } as CSSProperties}
    >
      <div className="ly-vector-view" ref={view}>
        <div>
          {url && !ready && <img src={url} alt="SVG 效果预览" onError={() => fail(true)} />}
          {supports && (
            <iframe
              title="SVG 动画预览"
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              tabIndex={-1}
              aria-hidden={!ready}
              data-ready={ready}
              srcDoc={blank}
              onLoad={(e) => load(e.currentTarget)}
            />
          )}
        </div>
      </div>
      <div className="ly-vector-bar" role="group" aria-label="SVG 预览控制">
        {ready && (
          <>
            <button type="button" onClick={() => move(!running)}>
              {running ? <Pause size={15} /> : <Play size={15} />} {running ? '暂停' : '播放'}
            </button>
            <button type="button" aria-label="从头播放" title="从头播放" onClick={() => move(true, 0)}>
              <RotateCcw size={16} />
            </button>
          </>
        )}
        <button type="button" className="ly-vector-zoom" onClick={() => enlarge(!wide)}>
          {wide ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
          {wide ? '适应窗口' : '放大两倍'}
        </button>
      </div>
      {ready && !running && (
        <div className="ly-vector-seek">
          <input
            aria-label="画面时间，秒"
            type="range"
            min="0"
            max={end}
            value={at}
            step="0.05"
            onChange={(e) => move(false, e.currentTarget.valueAsNumber)}
          />
          <output>{at.toFixed(2)} 秒</output>
        </div>
      )}
      {!!check.fixes.length && (
        <div className="ly-vector-note">
          <span>预览已{check.fixes.join('、')}，原文件不变。</span>
          <button type="button" disabled={save} className="text-btn" onClick={saveRepair}>
            另存修复版
          </button>
        </div>
      )}
    </div>
  )
}
