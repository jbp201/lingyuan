import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowUpRight, Braces, Download, ListChecks, Network, RotateCcw } from 'lucide-react'
import { go, id, scope, threadById, toast, ui, useStoreStatus } from '../../core/app'
import { useComputer } from '../../computer/session'
import { useWriter } from '../../writing/state'
import { platform } from '../../platform'
import { Modal, Spinner } from '../../ui/primitives'
import type { Theme } from '../contracts'
import { drawing } from '../geometry'
import { createBoard } from '../library'
import { errorText, themeLabels } from '../model'
import { ExportDialog } from '../Export'
import { arrangeFlow, type Conversion } from './layout'
import { directions, FlowError, limits, readFlow, type Direction, type Flow } from './syntax'
import { Canvas, collectParts, Highlights, List, type Part } from './View'
import '../board.css'
import './preview.css'

type Props = { owner: string; thread: string; source: string; current: () => boolean; close: () => void }
type Tab = 'preview' | 'check' | 'source'
type Input = { raw: string; flow?: Flow; error?: FlowError }
type Plan = { value?: Conversion; error?: FlowError }

const failure = (e: unknown) => (e instanceof FlowError ? e : new FlowError(errorText(e)))
function parse(raw: string): Input {
  try {
    return { raw, flow: readFlow(raw) }
  } catch (e) {
    return { raw, error: failure(e) }
  }
}
function layout(flow: Flow | undefined, direction: Direction): Plan {
  if (!flow) return {}
  try {
    return { value: arrangeFlow(flow, direction) }
  } catch (e) {
    return { error: failure(e) }
  }
}
function suggestion(flow?: Flow) {
  const item = flow?.nodes.find(
    (n) => n.label !== n.id && !/^(?:开始|结束|起点|入口|起始|终点|start|end)$/i.test(n.label),
  )
  const title = Array.from(item?.label.replace(/\s+/gu, ' ') || '')
    .slice(0, 38)
    .join('')
  return title ? title + (/图$/.test(title) ? '' : '流程图') : '对话流程图'
}
function checked(value: string) {
  const name = value.trim()
  if (!name || name.length > 120) return '白板名称需要 1 至 120 个字符。'
  if (/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069\ufffe\uffff]/u.test(name))
    return '请移除名称中的特殊控制字符。'
  return ''
}
function stay(thread: string) {
  const state = useComputer.getState().status
  return (
    ui().page !== 'thread' ||
    state === 'active' ||
    state === 'paused' ||
    !!useWriter.getState().target?.side ||
    !!threadById(thread)?.entries.some(
      (e) => e.state === 'queued' || e.state === 'running' || e.state === 'review',
    )
  )
}
const tabs = [
  ['preview', '预览', Network],
  ['check', '核对关系', ListChecks],
  ['source', '源码副本', Braces],
] as const
const themes: Theme[] = ['forest', 'ocean', 'copper', 'mono']

export default function ImportSheet(props: Props) {
  const ready = useStoreStatus((s) => s.ready && s.scope === props.owner)
  if (!ready || !props.current())
    return (
      <Modal title="转为白板" close={props.close} small>
        <p>原回答或账号已切换。请从当前设备的原回答重新打开。</p>
      </Modal>
    )
  return <Panel {...props} />
}

function Panel({ owner, thread, source, current, close }: Props) {
  const [accepted, accept] = useState(() => parse(source))
  const [text, change] = useState(source)
  const { flow } = accepted
  const [tab, view] = useState<Tab>(flow ? 'preview' : 'source')
  const [direction, turn] = useState<Direction>(flow?.direction || 'TD')
  const [theme, color] = useState<Theme>('forest')
  const [name, rename] = useState<string>()
  const [picked, focus] = useState<Part>()
  const [visit, navigate] = useState(0)
  const [issue, report] = useState('')
  const [exporting, exportTo] = useState(false)
  const [saving, wait] = useState<'open' | 'copy'>()
  const [locate, point] = useState<{ line: number; column: number }>()
  const edit = useRef<HTMLTextAreaElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const art = useRef<SVGGElement>(null)
  const active = useRef(true)
  const locked = useRef(false)
  const plan = useMemo(() => layout(flow, direction), [flow, direction])
  const title = name ?? suggestion(flow)
  const invalid = checked(title)
  const data = useMemo(
    () => plan.value && { ...plan.value.data, title: title.trim(), theme },
    [plan.value, title, theme],
  )
  const scene = useMemo(() => plan.value && drawing(plan.value.data), [plan.value])
  const parts = useMemo(
    () => (flow && scene && plan.value ? collectParts(flow, plan.value.data, scene) : []),
    [flow, scene, plan.value],
  )
  const dirty = text !== accepted.raw
  const error = dirty ? undefined : accepted.error || plan.error
  const valid = !dirty && !error && !invalid && !!data && !!scene
  const keep = stay(thread)
  const tall = tab === 'preview' && scene && scene.bounds.h > scene.bounds.w && scene.bounds.h > 390
  const see = (item: Part) => {
    focus(item)
    navigate((n) => n + 1)
    view('preview')
  }
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useLayoutEffect(() => {
    const panel = content.current?.parentElement
    if (panel) panel.scrollTop = 0
  }, [tab, accepted])
  useLayoutEffect(() => {
    if (tab !== 'source' || !locate || !edit.current) return
    const field = edit.current
    const lines = field.value.split('\n')
    const i = Math.min(lines.length - 1, Math.max(0, locate.line - 1))
    const from = lines.slice(0, i).reduce((n, line) => n + line.length + 1, 0)
    const start = from + Math.min(lines[i].length, Math.max(0, locate.column - 1))
    field.focus({ preventScroll: true })
    field.setSelectionRange(start, from + lines[i].length)
    field.scrollTop = Math.max(0, (i - 2) * (parseFloat(getComputedStyle(field).lineHeight) || 22))
    field.scrollIntoView({ block: 'nearest' })
  }, [tab, locate])
  const dismiss = () => {
    if (!locked.current) close()
  }
  const line = (n: number, column = 1) => {
    point({ line: n, column })
    view('source')
  }
  function reparse(value: string, next: Tab = 'preview') {
    const update = parse(value)
    accept(update)
    change(value)
    report('')
    point(undefined)
    focus(undefined)
    if (update.flow) turn(update.flow.direction)
    view(update.error ? 'source' : next)
  }
  function switchTab(target: Tab) {
    if (saving) return
    report('')
    point(undefined)
    if (target !== 'source' && dirty) {
      reparse(text, target)
      return
    }
    if (target === 'preview') focus(undefined)
    view(target)
  }
  async function save(open: boolean) {
    if (!data || !valid || locked.current) return
    locked.current = true
    report('')
    wait(open ? 'open' : 'copy')
    try {
      if (!current() || scope() !== owner) throw Error('原回答或账号已变化，请重新打开。')
      const item = await createBoard(owner, data)
      if (!active.current || !current() || scope() !== owner) return
      close()
      if (open && !stay(thread)) go('board', { boardRequest: { id: id(), itemId: item.id } })
      else toast('已另存到图解白板 · ' + item.data.title)
    } catch (e) {
      if (active.current && scope() === owner) {
        report(errorText(e))
        wait(undefined)
        locked.current = false
      }
    }
  }
  return (
    <>
      <Modal
        title="转为白板"
        close={dismiss}
        extra="lyflow-modal"
        wide
        foot={
          <>
            {issue && (
              <p className="lyflow-error" role="alert">
                {issue}
              </p>
            )}
            {tab === 'source' ? (
              <>
                <button type="button" className="btn" onClick={dismiss}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!text.trim() || text.length > limits.source}
                  onClick={() => reparse(text)}
                >
                  更新预览
                </button>
              </>
            ) : tab === 'check' ? (
              <>
                <button type="button" className="btn" onClick={dismiss}>
                  取消
                </button>
                <button type="button" className="btn primary" onClick={() => switchTab('preview')}>
                  返回预览
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="text-btn lyflow-export"
                  title="导出文件"
                  disabled={!valid || !!saving}
                  onClick={() => exportTo(true)}
                >
                  <Download size={15} />
                  导出
                </button>
                <button
                  type="button"
                  className={'btn' + (keep ? ' primary' : '')}
                  disabled={!valid || !!saving}
                  onClick={() => void save(false)}
                >
                  {saving === 'copy' && <Spinner />}另存新白板
                </button>
                {!keep && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!valid || !!saving}
                    onClick={() => void save(true)}
                  >
                    {saving === 'open' ? <Spinner /> : <ArrowUpRight size={15} />}另存并编辑
                  </button>
                )}
              </>
            )}
          </>
        }
      >
        <div className="lyflow-content" data-tall={!!tall} ref={content}>
          <nav aria-label="流程图视图">
            {tabs.map(([key, label, Icon]) => (
              <button
                type="button"
                key={key}
                aria-pressed={tab === key}
                disabled={
                  !!saving || (key !== 'source' && !flow && !dirty) || (key === 'check' && !dirty && !data)
                }
                onClick={() => switchTab(key)}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </nav>
          {tab === 'preview' && flow && (
            <div className="lyflow-settings">
              <label>
                白板名称
                <input
                  className="input"
                  aria-label="白板名称"
                  disabled={!!saving}
                  value={title}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                图面方向
                <select
                  className="input"
                  aria-label="图面方向"
                  disabled={!!saving}
                  value={direction}
                  onChange={(e) => {
                    turn(e.target.value as Direction)
                    focus(undefined)
                    report('')
                  }}
                >
                  {Object.entries(directions).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                      {key === flow.direction ? ' · 原图' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                配色
                <select
                  className="input"
                  aria-label="配色"
                  disabled={!!saving}
                  value={theme}
                  onChange={(e) => color(e.target.value as Theme)}
                >
                  {themes.map((key) => (
                    <option key={key} value={key}>
                      {themeLabels[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {tab === 'preview' && invalid && (
            <p className="lyflow-error" role="alert">
              {invalid}
            </p>
          )}
          {error && (
            <div className="lyflow-error" role="alert">
              <AlertCircle size={17} />
              <span>
                <b>
                  第 {error.line} 行 · 第 {error.column} 列
                </b>
                {error.message}
              </span>
              <button className="text-btn" type="button" onClick={() => line(error.line, error.column)}>
                定位
              </button>
            </div>
          )}
          {flow && tab !== 'source' && (
            <div className="lyflow-count">
              <b>
                {flow.nodes.length} 个节点 · {flow.edges.length} 条连线
                {flow.groups.length ? ' · ' + flow.groups.length + ' 个分组' : ''}
              </b>
              <span>
                {directions[direction]}
                {direction !== flow.direction ? ' · 已调整' : ''}
              </span>
            </div>
          )}
          {tab === 'preview' && data && scene && (
            <>
              <Canvas
                key={direction + visit}
                data={data}
                scene={scene}
                parts={parts}
                art={art}
                initial={picked}
                locate={line}
                direction={direction}
              />
              {tall && <Highlights scene={scene} parts={parts} focus={see} />}
              {plan.value?.warnings.map((message) => (
                <p key={message} className="lyflow-notice">
                  {message}
                </p>
              ))}
              {keep && <small>当前保留原工作区。另存后可在「图解白板」中打开。</small>}
            </>
          )}
          {tab === 'check' && data && <List parts={parts} locate={line} focus={see} />}
          {tab === 'source' && (
            <>
              <div className="lyflow-code-bar">
                <small>
                  {text.length.toLocaleString('zh-CN')} 字符 · {text.split('\n').length} 行
                </small>
                <button
                  type="button"
                  className="text-btn"
                  disabled={text === source}
                  onClick={() => reparse(source, 'source')}
                >
                  <RotateCcw size={14} />
                  恢复原代码
                </button>
              </div>
              <textarea
                className="input"
                value={text}
                rows={12}
                wrap="off"
                ref={edit}
                spellCheck={false}
                autoComplete="off"
                aria-label="流程图源码副本"
                onChange={(e) => {
                  change(e.target.value)
                  point(undefined)
                }}
              />
              {text.length > limits.source ? (
                <p className="lyflow-error" role="alert">
                  源码超过 48,000 个字符，请先缩短。
                </p>
              ) : (
                <small>
                  {dirty ? '改动尚未应用。更新预览后再另存。' : '这里只修改本机副本，原回答中的源码保留。'}
                </small>
              )}
            </>
          )}
          <details className="lyflow-guide">
            <summary>支持的流程图语法与限制</summary>
            <p>
              仅在本机转换 Mermaid 的 flowchart 和 graph 子集。图头方向支持
              TD、TB、BT、LR、RL。独立语句换行或用分号隔开。普通 %% 注释须单独成行。
            </p>
            <p>
              编号可含文字、数字、下划线和词间短横线。方括号对应圆角矩形，圆括号及圆括号内的方括号对应胶囊，双圆括号对应椭圆，花括号对应判断框。数据库用{' '}
              <code>[(…)]</code>。标签可用双引号包住，<code>{'<br/>'}</code> 表示换行。
            </p>
            <p>
              支持 <code>{'-->、---、-.->、-.-、<-->'}</code>、带文字的连线、链式连接、用 &amp;
              并列的节点及一层 subgraph 分组。跨组连线请写在分组外。双向关系可用一条双向箭头。
            </p>
            <p>
              不转换指令、样式、链接、外部内容、嵌套分组、分组方向、自连线或同向重边。最多 48,000
              个字符、1,200 行、120 个节点、220 条连线、24 个分组。
            </p>
            <p>
              白板沿用灵元形状和配色。图面方向只改变排布，起点和终点保持不变。另存会新建本机可编辑白板，导出的文件不加密。
            </p>
          </details>
        </div>
      </Modal>
      {exporting && data && valid && (
        <ExportDialog
          api={{
            scope: owner,
            saveFile: (name, mime, bytes) => {
              if (!current() || owner !== scope()) throw Error('资料空间已变化，请重新打开。')
              return platform.saveFile(name, mime, bytes)
            },
          }}
          data={data}
          art={() => art.current}
          close={() => exportTo(false)}
        />
      )}
    </>
  )
}
