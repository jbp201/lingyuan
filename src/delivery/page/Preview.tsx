import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  Copy,
  FilePenLine,
  Monitor,
  MousePointer2,
  RotateCw,
  Smartphone,
  X,
} from 'lucide-react'
import { debugPage, type Connection } from '../../code/preview-channel'
import { elementName, type Observation, type FrameRect } from '../../code/preview-protocol'
import { safeError, scope, toast, warn } from '../../core/app'
import { copyText } from '../../core/clipboard'
import type { Thread } from '../../core/types'
import { IconButton, Spinner } from '../../ui/primitives'
import ChooseSources from '../ChooseSources'
import OutputPreview from '../OutputPreview'
import { InlineReader } from '../../text-reader'
import type { Source } from '../files'
import type { SourceVersion } from '../source-review'
import { anchorName, labels, sameFiles, type Anchor, type PageFocus } from './focus'
import { describeElement, excerpt, tracePage, type Trace } from './trace'
import './page.css'

const sizes = [
  { label: '适应', width: 0 },
  { label: '手机', width: 390, icon: Smartphone },
  { label: '桌面', width: 1280, icon: Monitor },
]
const tagNames = new Map([
  ['button', '按钮'],
  ['a', '链接'],
  ['input', '输入框'],
  ['textarea', '文本框'],
  ['select', '下拉框'],
  ['img', '图片'],
  ['p', '段落'],
  ['li', '列表项'],
  ['header', '页眉'],
  ['footer', '页脚'],
  ['main', '主要内容'],
  ['nav', '导航栏'],
  ['article', '文章'],
  ['section', '区块'],
  ['div', '容器'],
  ['span', '行内元素'],
])
type Target = { width: number; height: number; element: Observation; trace: Trace }

function outline(node: HTMLDivElement | null, rect: FrameRect | null) {
  if (!node) return
  node.hidden = !rect
  if (!rect) return
  node.style.transform = 'translate(' + rect.x + 'px,' + rect.y + 'px)'
  node.style.width = rect.width + 'px'
  node.style.height = rect.height + 'px'
}

function Examples({ trace, anchors }: { trace: Trace; anchors: Anchor[] }) {
  const [picked, choose] = useState(0)
  const current = anchors[picked] ?? anchors[0]
  const example = excerpt(trace.sources.get(current.path)!, current)
  const kinds = Array.from(new Set(anchors.map((a) => a.kind)))
  const related = anchors.filter((a) => a.kind === current.kind)
  return (
    <div className="ly-site-locations">
      <div role="group" aria-label="查看关联源码">
        {kinds.map((kind) => {
          const count = anchors.filter((a) => a.kind === kind).length
          return (
            <button
              type="button"
              key={kind}
              aria-pressed={current.kind === kind}
              onClick={() => choose(anchors.findIndex((a) => a.kind === kind))}
            >
              {labels[kind]}
              {count > 1 && ' ' + count}
            </button>
          )
        })}
      </div>
      {related.length > 1 ? (
        <select
          aria-label="选择匹配的规则"
          value={anchors.indexOf(current)}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {related.map((a, i) => (
            <option value={anchors.indexOf(a)} key={anchorName(a)}>
              {i + 1} · {a.path} · {a.line}:{a.column}
              {!a.exact && '（约）'}
            </option>
          ))}
        </select>
      ) : (
        <small>
          <bdi>{current.path}</bdi> · {current.line}:{current.column}
          {!current.exact && '（约）'}
        </small>
      )}
      <pre key={anchorName(current)}>
        {example.before}
        <mark>{example.active}</mark>
        {example.after}
      </pre>
    </div>
  )
}

function Selection({
  target,
  stale,
  parent,
  clear,
  requirement,
  edit,
  review,
}: {
  target: Target
  stale: boolean
  parent: () => void
  clear: () => void
  requirement: string
  edit: (text: string) => void
  review: (value?: PageFocus) => void
}) {
  const { element, trace, width } = target
  const { anchors, caution } = useMemo(() => describeElement(trace, element), [trace, element])
  const { origin, rect } = element
  const size = Math.round(rect.width) + ' × ' + Math.round(rect.height) + ' px'
  const font = parseFloat(element.styles['font-size'] || '')
  const name = tagNames.get(element.tag) || element.tag
  return (
    <div className="ly-site-selection">
      <div className="ly-site-target">
        <strong>{elementName(element)}</strong>
        {element.parent && (
          <button type="button" className="text-btn" onClick={parent}>
            <ArrowUp size={14} />
            选父级
          </button>
        )}
        <IconButton icon={X} size={15} label="取消元素选择" onClick={clear} />
      </div>
      <small>
        {origin?.direct && origin.count > 1
          ? '第 ' + (origin.order + 1) + ' 个' + name + '，共 ' + origin.count + ' 个'
          : name}
        {' · ' + size}
        {Number.isFinite(font) && ' · 字号 ' + Math.round(font * 10) / 10 + ' px'}
      </small>
      {caution && <p className="ly-site-warning">{caution}</p>}
      {!!anchors.length && <Examples key={anchorName(anchors[0])} trace={trace} anchors={anchors} />}
      <label>
        想怎么改
        <textarea
          aria-label="描述这处修改"
          rows={2}
          value={requirement}
          onChange={(e) => edit(e.target.value)}
          placeholder="例如，把这个按钮改成深蓝色，只在手机上铺满一行"
        />
      </label>
      <button
        type="button"
        className="btn primary"
        onClick={() => review(anchors.length ? { width, anchors } : undefined)}
      >
        <Check size={15} />
        {stale ? '重新打开当前版本' : anchors.length ? '核对修改范围' : '普通修订'}
      </button>
      <small>先核对位置和要带入的文件，回到原对话后手动发送。</small>
    </div>
  )
}

export default function PagePreview({
  thread,
  choice,
  source,
  requirement,
  edit,
  reopen,
  complete,
}: {
  thread: Thread
  choice: SourceVersion
  source: Source
  requirement: string
  edit: (text: string) => void
  reopen: () => void
  complete: () => void
}) {
  // Keep the inspected version fixed until this particular preview closes.
  const [owner] = useState(scope)
  const [version] = useState<SourceVersion>(() => ({
    entry: choice.entry,
    set: { ...choice.set, files: choice.set.files.map(({ path, text }) => ({ path, text })) },
  }))
  const files = version.set.files
  const file = files.find((f) => f.path === source.path)!
  const stale = !sameFiles(version.set, choice.set)
  const [revision, reload] = useState(0)
  const [raw, showRaw] = useState(false)
  const [ordinary, fallback] = useState(false)
  const [status, connect] = useState<Connection>('connecting')
  const [picking, pick] = useState(false)
  const [target, inspect] = useState<Target>()
  const [issue, report] = useState('')
  const [errors, log] = useState<string[]>([])
  const [confirmation, ask] = useState<{ focus?: PageFocus }>()
  const [viewport, resize] = useState(0)
  const [area, measure] = useState({ width: 0, height: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const border = useRef<HTMLDivElement>(null)
  const session = useRef<ReturnType<typeof debugPage> | null>(null)
  const requested = useRef(false)
  const width = Math.max(1, viewport || target?.width || area.width)
  // Opening the inspector must not change the media query results or hide
  // the selected element. Fit the same viewport inside the remaining space.
  const fit = Math.min(1, Math.max(1, area.width) / width)
  const height =
    target?.width === width ? target.height : Math.max(1, Math.min(3840, Math.floor(area.height / fit)))
  const scale = Math.min(fit, Math.max(1, area.height) / height)
  const ready = area.width > 0 && area.height > 0 && !ordinary && !raw
  const dimensions = useRef({ width, height })

  useLayoutEffect(() => {
    const node = stage.current
    if (!node) return
    const read = () => {
      if (node.clientWidth && node.clientHeight)
        measure({ width: node.clientWidth, height: node.clientHeight })
    }
    read()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read)
      return () => window.removeEventListener('resize', read)
    }
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [ordinary])
  useLayoutEffect(() => {
    dimensions.current = { width, height }
    if (target && !raw) {
      const ticket = requestAnimationFrame(() => session.current?.control({ kind: 'refresh' }))
      return () => cancelAnimationFrame(ticket)
    }
  }, [width, height, !!target, raw])
  useEffect(() => {
    if (!ready || !frame.current) return
    let alive = true
    connect('connecting')
    void tracePage(file, files)
      .then((trace) => {
        if (!frame.current || !alive) return
        session.current = debugPage(frame.current, trace.page, trace.index.insertion, connect, (event) => {
          if (!alive) return
          if (event.kind === 'outline') {
            outline(border.current, event.rect)
          } else if (event.kind === 'selection') {
            if (!event.refresh && !requested.current) return
            inspect((previous) =>
              event.refresh && !previous
                ? previous
                : { trace, element: event.selection, ...dimensions.current },
            )
            outline(border.current, event.selection.rect)
            report('')
            if (!event.refresh) {
              requested.current = false
              pick(false)
              requestAnimationFrame(() => {
                if (!alive || !pane.current || !stage.current) return
                pane.current.scrollTop = 0
                const below =
                  pane.current.getBoundingClientRect().top >= stage.current.getBoundingClientRect().bottom
                if (below) stage.current.scrollIntoView({ block: 'start', inline: 'nearest' })
                else pane.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              })
            }
          } else if (event.kind === 'runtime') {
            log((old) =>
              old.length >= 3 || old.includes(event.error.text)
                ? old
                : [...old, event.error.text.slice(0, 240)],
            )
          } else if (event.kind === 'cancel' || event.kind === 'removed' || event.kind === 'missing') {
            requested.current = false
            pick(false)
            if (event.kind !== 'cancel') {
              inspect(undefined)
              outline(border.current, null)
              report('这个元素已变化，请重新选取或使用普通修订。')
            }
          }
        })
      })
      .catch((e) => {
        if (alive) {
          report(safeError(e))
          connect('unavailable')
        }
      })
    return () => {
      alive = false
      requested.current = false
      session.current?.dispose()
      session.current = null
    }
  }, [ready, file, files, revision])

  function toggle(on: boolean) {
    requested.current = on
    pick(on)
    report('')
    session.current?.control({ kind: 'pick', enabled: on })
  }
  function clear() {
    requested.current = false
    pick(false)
    inspect(undefined)
    report('')
    outline(border.current, null)
    session.current?.control({ kind: 'clear' })
  }
  function parent() {
    requested.current = true
    session.current?.control({ kind: 'parent' })
  }
  const revise = (focus?: PageFocus) => {
    if (stale) return reopen()
    if (focus && focus.width !== width) {
      report('预览宽度刚有变化，请核对更新后的位置。')
      session.current?.control({ kind: 'refresh' })
      return
    }
    ask({ focus })
  }
  const stopped = status === 'unavailable'
  const originalPreview = () => {
    clear()
    log([])
    connect('connecting')
    fallback(!ordinary)
  }
  return (
    <div className="ly-site-view">
      <div className="ly-site-toolbar">
        {ordinary && (
          <button type="button" className="text-btn" onClick={originalPreview}>
            <MousePointer2 size={14} />
            返回点选预览
          </button>
        )}
        {!ordinary && (
          <div className="switch-tabs">
            <button type="button" data-active={!raw} onClick={() => showRaw(false)}>
              效果
            </button>
            <button
              type="button"
              data-active={raw}
              onClick={() => {
                clear()
                log([])
                connect('connecting')
                showRaw(true)
              }}
            >
              源码
            </button>
          </div>
        )}
        {!ordinary && !raw && (
          <IconButton
            icon={RotateCw}
            size={15}
            label="重新预览"
            onClick={() => {
              clear()
              log([])
              connect('connecting')
              reload((n) => n + 1)
            }}
          />
        )}
        {!ordinary && (
          <button
            type="button"
            className="text-btn"
            onClick={() =>
              void copyText(file.text)
                .then(() => toast('已复制文件内容'))
                .catch(warn)
            }
          >
            <Copy size={14} />
            复制全文
          </button>
        )}
        <button className="text-btn" type="button" disabled={stale} onClick={() => revise()}>
          <FilePenLine size={15} />
          普通修订
        </button>
      </div>
      {stale && (
        <div role="alert" className="ly-site-notice">
          交付版本已经变化，已保留你的修改要求。
          <button className="text-btn" type="button" onClick={reopen}>
            重新打开当前版本
          </button>
        </div>
      )}
      {ordinary ? (
        <OutputPreview file={file} all={files} />
      ) : (
        <>
          {raw && (
            <div className="ly-output-stage">
              <InlineReader name={file.path} text={file.text} origin="网页交付源码" />
            </div>
          )}
          <div className="ly-site-render" hidden={raw}>
            <div className="ly-site-display">
              <button
                type="button"
                className="btn sm ly-site-pick"
                aria-busy={status === 'connecting'}
                aria-pressed={picking}
                disabled={status !== 'ready'}
                onClick={() => toggle(!picking)}
              >
                {status === 'connecting' ? <Spinner /> : <MousePointer2 size={15} />}
                {picking ? '取消点选' : '选元素'}
              </button>
              <div className="switch-tabs" aria-label="预览宽度" role="group">
                {sizes.map(({ label, width: next, icon: Icon }) => (
                  <button
                    key={label}
                    type="button"
                    data-active={viewport === next}
                    aria-pressed={viewport === next}
                    title={next ? label + ' · ' + next + ' px' : '适应窗口'}
                    onClick={() => {
                      resize(next)
                      if (!next && viewport) inspect((target) => target && { ...target, ...area })
                    }}
                  >
                    {Icon && <Icon size={14} />}
                    {label}
                  </button>
                ))}
              </div>
              <small>
                {width} px{scale < 1 && ' · ' + Math.round(100 * scale) + '%'}
              </small>
            </div>
            {(picking || stopped || issue) && (
              <div className="ly-site-notice" role="status">
                {picking
                  ? '在下方点选元素，点选期间不会触发它的点击操作。'
                  : issue || '此页面暂时无法定位元素，可以使用普通修订。'}
                {stopped && (
                  <button type="button" className="text-btn" onClick={originalPreview}>
                    使用原预览
                  </button>
                )}
              </div>
            )}
            <div className="ly-site-grid" data-open={!!target && !picking}>
              <div className="ly-site-canvas" ref={stage} data-picking={picking}>
                <div style={{ width: width * scale, height: height * scale }}>
                  <div
                    className="ly-site-screen"
                    style={{ width, height, transform: 'scale(' + scale + ')' }}
                  >
                    <iframe
                      title="本机网页预览"
                      sandbox="allow-scripts"
                      ref={frame}
                      referrerPolicy="no-referrer"
                    />
                    <div
                      className="ly-site-outline"
                      hidden
                      ref={border}
                      style={{ outlineWidth: Math.max(2, 2 / scale) }}
                    />
                  </div>
                </div>
              </div>
              {target && !picking && (
                <div ref={pane} className="ly-site-pane">
                  <Selection
                    target={target}
                    stale={stale}
                    requirement={requirement}
                    edit={edit}
                    clear={clear}
                    parent={parent}
                    review={revise}
                  />
                </div>
              )}
            </div>
            {!!errors.length && (
              <details>
                <summary>页面提示 · {errors.length}</summary>
                <pre>{errors.join('\n')}</pre>
                {!stopped && (
                  <button type="button" className="text-btn" onClick={originalPreview}>
                    使用原预览
                  </button>
                )}
              </details>
            )}
          </div>
        </>
      )}
      {confirmation && (
        <ChooseSources
          thread={thread}
          choices={[version]}
          page={{ owner, path: file.path, focus: confirmation.focus, requirement, edit, complete, stale }}
          close={() => ask(undefined)}
        />
      )}
    </div>
  )
}
