import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bug, ListChecks, MousePointer2, PanelLeftClose, PanelLeftOpen, RefreshCw, X } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { dirty, type CodeWorkspace } from './workspace'
import { preparePage } from './preview'
import { debugPage, type Connection } from './preview-channel'
import type { Findings, FrameRect, Observation, PreviewControl, RuntimeError } from './preview-protocol'
import type { Location } from './preview-source'
import { PreviewViewport, useViewport, ViewportControls } from './PreviewViewport'
import { PreviewDetails, type DraftAction, type Panel } from './PreviewDetails'
import './preview.css'

export async function pagePreview(workspace: CodeWorkspace, path: string) {
  const { tabs, project } = workspace.getState()
  if (!project) throw new Error('请打开项目。')
  const { lease } = project
  const sources = new Map<string, string>()
  const drafts = new Set<string>()
  async function load(target: string) {
    const previous = sources.get(target)
    if (previous !== undefined) return previous
    const tab = tabs.find((file) => file.path === target)
    const text = tab?.text ?? (await workspace.read(target, lease)).text
    if (tab && dirty(tab)) drafts.add(target)
    sources.set(target, text)
    return text
  }
  const file = { path, text: await load(path) }
  const [page, { indexPage }] = await Promise.all([preparePage(file, load), import('./preview-source')])
  workspace.assertCurrent(lease)
  return { page, path, sources, drafts, index: indexPage(path, page, sources), lease }
}
export type Preview = Awaited<ReturnType<typeof pagePreview>>

function appendError(list: RuntimeError[], next: RuntimeError) {
  // The existing frame console and the detailed observer may report the same
  // error in either order. Prefer the entry with a script position.
  const previous = list.find(
    (item) =>
      item.text === next.text &&
      (item.script < 0 ||
        next.script < 0 ||
        (item.script === next.script && item.line === next.line && item.column === next.column)),
  )
  if (previous) {
    if (previous.script >= 0 || next.script < 0) return list
    return list.map((item) => (item === previous ? next : item))
  }
  return [...list.slice(-39), next]
}
function outlineBox(node: HTMLDivElement | null, rect: FrameRect | null) {
  if (!node) return
  node.style.display = rect ? 'block' : 'none'
  if (!rect) return
  node.style.transform = 'translate(' + rect.x + 'px,' + rect.y + 'px)'
  node.style.width = rect.width + 'px'
  node.style.height = rect.height + 'px'
}

function revealDistance(start: number, size: number, space: number) {
  if (start >= 4 && start + size <= space - 4) return 0
  return size > space - 24 ? start - 12 : start + (size - space) / 2
}

export function ProjectPreview({
  preview,
  workspace,
  visible,
  expanded,
  expand,
  navigate,
  deliver,
  reload,
  close,
}: {
  preview: Preview
  workspace: CodeWorkspace
  visible: boolean
  expanded: boolean
  expand: (value: boolean) => void
  navigate: (path: string, line: number, column: number, length: number, expected: string) => void
  deliver?: DraftAction
  reload: () => void
  close: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const outline = useRef<HTMLDivElement>(null)
  const session = useRef<ReturnType<typeof debugPage> | null>(null)
  const [status, connect] = useState<Connection>('connecting')
  const [panel, show] = useState<Panel>()
  const [large, enlarge] = useState(false)
  const [locating, waitForElement] = useState(false)
  const [selection, select] = useState<Observation>()
  const [errors, log] = useState<RuntimeError[]>([])
  const [picking, pick] = useState(false)
  const [report, results] = useState<Findings>()
  const [notice, tell] = useState('')
  const [panHint, suggestPan] = useState(false)
  const view = useViewport()
  const { width, height, ready, stage, stageSize, scale } = view
  const { tabs, project } = workspace.getState()
  useEffect(() => {
    if (!visible || !view.overflow) {
      suggestPan(false)
      return
    }
    suggestPan(true)
    const timer = setTimeout(() => suggestPan(false), 3000)
    return () => clearTimeout(timer)
  }, [visible, view.overflow, view.display.zoom, width, height])
  // Keep track of the last known saved version when a tab is closed. A
  // discarded edit can restore the preview, a saved edit can invalidate it.
  const [savedMismatch, trackSaved] = useState(() => new Set(preview.drafts))
  useEffect(() => {
    trackSaved((previous) => {
      let next: Set<string> | undefined
      for (const tab of tabs) {
        const captured = preview.sources.get(tab.path)
        if (captured === undefined) continue
        const differs = tab.base?.text !== captured
        if (previous.has(tab.path) === differs) continue
        next ??= new Set(previous)
        if (differs) next.add(tab.path)
        else next.delete(tab.path)
      }
      return next ?? previous
    })
  }, [tabs, preview])
  const stale =
    project?.lease !== preview.lease ||
    Array.from(preview.sources).some(([path, text]) => {
      const tab = tabs.find((item) => item.path === path)
      return tab ? tab.text !== text : savedMismatch.has(path)
    })

  useEffect(() => {
    if (!ready || !frame.current) return
    const current = debugPage(frame.current, preview.page, preview.index.insertion, connect, (event) => {
      switch (event.kind) {
        case 'outline':
          outlineBox(outline.current, event.rect)
          break
        case 'selection':
          outlineBox(outline.current, event.selection.rect)
          select(event.selection)
          if (!event.refresh) {
            waitForElement(false)
            enlarge(false)
            show('element')
            pick(false)
            tell('')
          }
          break
        case 'cancel':
          pick(false)
          break
        case 'findings':
          results(event.report)
          break
        case 'runtime':
          log((previous) => appendError(previous, event.error))
          break
        case 'removed':
          select(undefined)
          tell('选中元素已被页面移除，请重新点选。')
          break
        case 'missing':
          waitForElement(false)
          tell('该元素已失效，请重新检查。')
          break
      }
    })
    session.current = current
    return () => {
      session.current = null
      current.dispose()
    }
  }, [preview, ready])
  function control(command: PreviewControl) {
    session.current?.control(command)
  }
  function inspect(command: PreviewControl) {
    waitForElement(true)
    control(command)
  }
  useEffect(() => {
    if (!locating) return
    const timer = setTimeout(() => {
      waitForElement(false)
      tell('未收到元素信息，请重新检查或刷新预览。')
    }, 4500)
    return () => clearTimeout(timer)
  }, [locating])
  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => control({ kind: 'refresh' }), 140)
    return () => clearTimeout(timer)
  }, [width, height, visible])
  useLayoutEffect(() => {
    if (!visible || panel !== 'element' || !selection || !stage.current || !outline.current) return
    const node = stage.current
    const bounds = node.getBoundingClientRect()
    const target = outline.current.getBoundingClientRect()
    // Scroll only the surrounding canvas when an inspector or zoom change
    // would hide the selected element. Keep the page's scroll state intact.
    const dx = revealDistance(target.left - bounds.left, target.width, node.clientWidth)
    const dy = revealDistance(target.top - bounds.top, target.height, node.clientHeight)
    if (dx || dy) node.scrollBy(dx, dy)
  }, [selection, stage, stageSize, scale, panel, visible])
  useEffect(() => {
    if (!picking && !large) return
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        enlarge(false)
        pick(false)
        control({ kind: 'pick', enabled: false })
      }
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [picking, large])
  useEffect(() => {
    if (!visible) {
      enlarge(false)
      pick(false)
      control({ kind: 'pick', enabled: false })
    }
  }, [visible])
  function pickMode(enabled: boolean) {
    tell('')
    if (enabled) {
      show(undefined)
      view.pan(false)
    }
    pick(enabled)
    control({ kind: 'pick', enabled })
  }
  function scan() {
    pickMode(false)
    show('checks')
    results(undefined)
    control({ kind: 'scan' })
  }
  function closeDetails() {
    enlarge(false)
    waitForElement(false)
    tell('')
    show(undefined)
    select(undefined)
    control({ kind: 'clear' })
    outlineBox(outline.current, null)
  }
  function go(target: Location) {
    const expected = preview.sources.get(target.path)
    if (stale || expected === undefined) return
    enlarge(false)
    navigate(target.path, target.line, target.column, target.length, expected)
  }
  const hint = picking
    ? '点选一个页面元素，再按一次取消。'
    : view.panning
      ? '拖动画布移动，再按抓手退出。'
      : status === 'unavailable'
        ? '检查器暂不可用，仍可调整视口。'
        : notice || (panHint && !panel ? '点抓手可拖动画布，选「整页」可查看全貌。' : '')
  return (
    <section className="lyc-preview" data-inspector={!!panel && large} aria-label="网页预览">
      <div className="lyv-top">
        <strong>网页预览</strong>
        <span title={preview.path}>{preview.path}</span>
        {stale ? (
          <button className="lyv-stale" onClick={reload}>
            内容有变，刷新
          </button>
        ) : (
          savedMismatch.size > 0 && <small>含草稿</small>
        )}
        <IconButton
          extra="lyv-expand"
          icon={expanded ? PanelLeftOpen : PanelLeftClose}
          label={expanded ? '恢复分栏' : '展开预览'}
          size={15}
          onClick={() => expand(!expanded)}
        />
        <IconButton icon={RefreshCw} label="按最新内容刷新" size={15} onClick={reload} />
        <IconButton icon={X} label="关闭预览" size={16} onClick={close} />
      </div>
      <ViewportControls view={view} stopPicking={() => pickMode(false)} />
      <div className="lyv-tools">
        <button
          className="lyc-button"
          disabled={status !== 'ready'}
          aria-pressed={picking}
          onClick={() => pickMode(!picking)}
        >
          <MousePointer2 />
          {picking ? '取消点选' : '点选元素'}
        </button>
        <button
          className="lyc-button"
          disabled={status !== 'ready'}
          aria-pressed={panel === 'checks'}
          onClick={scan}
        >
          <ListChecks />
          页面检查{report && <b>{report.total}</b>}
        </button>
        <button
          className="lyc-button"
          data-error={!!errors.length}
          aria-pressed={panel === 'errors'}
          onClick={() => {
            pickMode(false)
            if (panel === 'errors') closeDetails()
            else show('errors')
          }}
        >
          <Bug />
          错误 <b aria-live="polite">{errors.length}</b>
        </button>
      </div>
      <div className="lyv-area" ref={view.area}>
        <PreviewViewport view={view} frame={frame} outline={outline} />
        {hint && (
          <div role="status" className="lyv-message">
            {hint}
          </div>
        )}
        {panel && (
          <PreviewDetails
            key={panel}
            panel={panel}
            large={large}
            expand={enlarge}
            data={{ preview, width, height, selection, report, errors, unsaved: savedMismatch.size > 0 }}
            widthView={view.display.zoom === 'width'}
            toggleWidth={() => {
              enlarge(false)
              view.update({ ...view.display, zoom: view.display.zoom === 'width' ? 0 : 'width' })
            }}
            parent={() => inspect({ kind: 'parent' })}
            close={closeDetails}
            refresh={() => (panel === 'checks' ? scan() : control({ kind: 'refresh' }))}
            focus={(id) => {
              view.pan(false)
              inspect({ kind: 'focus', id })
            }}
            back={() => show('checks')}
            go={go}
            stale={stale}
            deliver={locating ? undefined : deliver}
          />
        )}
      </div>
    </section>
  )
}
