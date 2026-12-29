import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ClipboardCheck,
  Download,
  FileImage,
  Image as Picture,
  Presentation as Present,
} from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { errorText, fileStem } from '../../model'
import { scope, useStoreStatus } from '../../../core/app'
import { platform } from '../../../platform'
import { useMedia } from '../../../ui/media'
import { rangeName } from '../ranges'
import {
  defaultRules,
  defaultStyle,
  labels,
  type Columns,
  type DataSource,
  type FigureProps,
  type Presentation,
  type Rules,
} from './model'
import { bounds, chooseArea, chooseColumns, collect } from './source'
import { prepare } from './data'
import { draw } from './draw'
import { dimensions, png, type Resolution } from './files'
import { slideDraft } from './slides'
import { KindPicker, FieldPicker, Appearance } from './Controls'
import { AuditPanel, type Position } from './Audit'
import { Preview } from './Preview'
import './figures.css'

type Tab = 'data' | 'style' | 'audit' | 'view'
const titles: Record<Tab, string> = { data: '数据', style: '版式', audit: '核对', view: '看图' }
type Ready = { request: object; source?: DataSource; error?: string }
type Phase = 'raster' | 'saving'

export default function Figures({ book, evaluate, selection, close, locate }: FigureProps) {
  const studio = useStudio()
  const [owner] = useState(studio.scope)
  const sheet = book.sheets[book.active]
  const used = useMemo(() => bounds(sheet), [sheet])
  const [fields, select] = useState(() => chooseColumns(book, evaluate, selection ?? used))
  const [range, rangeText] = useState(() => rangeName(fields.area))
  const [parseText, parse] = useState(false)
  const [rules, update] = useState<Rules>(defaultRules)
  const [style, change] = useState<Presentation>(defaultStyle)
  const [dpi, changeDpi] = useState<Resolution>(300)
  const [step, turn] = useState<Tab>('data')
  const [position, focus] = useState<Position>()
  const [message, tell] = useState('')
  const [rangeError, explain] = useState('')
  const [phase, wait] = useState<Phase>()
  const [loaded, show] = useState<Ready>()
  const narrow = useMedia('(max-width:790px)')
  const editor = useRef<HTMLDivElement>(null)
  const process = useRef<AbortController | undefined>(undefined)
  const active = useRef(true)
  const exit = useRef(close)
  exit.current = close
  const dirty = range.trim().toUpperCase() !== rangeName(fields.area)
  const request = useMemo(
    () => ({ book, evaluate, fields, parseText }),
    [book, evaluate, fields, parseText],
  )
  const current = loaded?.request === request && !dirty ? loaded : undefined
  const source = current?.source
  const result = useMemo(() => (source ? prepare(source, rules) : undefined), [source, rules])
  const built = useMemo(() => {
    if (!result?.data) return
    try {
      return { figure: draw(result.data, style) }
    } catch (e) {
      return { problem: errorText(e) }
    }
  }, [result, style])
  const figure = built?.figure
  const draft = useMemo(
    () => (figure && source && result?.data ? slideDraft(source, result.data, style) : undefined),
    [figure, source, result, style],
  )
  const pngLimit = !!figure && dimensions(figure, dpi).large
  const problem =
    rangeError || (dirty ? '请先应用输入的区域。' : current?.error || result?.issues[0] || built?.problem)
  const notices = [...(result?.notices ?? []), ...(figure?.notes ?? [])]
  if (pngLimit) notices.push('当前图幅的 PNG 像素过大，请降低分辨率或保存 SVG。')
  const busy = !!phase
  const live = () => active.current && owner === scope() && useStoreStatus.getState().ready
  const tab = step === 'view' && !narrow ? 'data' : step

  useEffect(() => {
    active.current = true
    const leave = () => {
      active.current = false
      process.current?.abort()
      exit.current()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      active.current = false
      process.current?.abort()
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => {
      void collect(book, evaluate, fields, parseText, signal)
        .then((data) => {
          if (!signal.aborted) show({ request, source: data })
        })
        .catch((e) => {
          if (!signal.aborted) show({ request, error: errorText(e) })
        })
    }, 36)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [request, book, evaluate, fields, parseText])
  function choose(next: Columns) {
    const spread = { ...next.spread }
    let removed = false
    for (const [key, col] of Object.entries(spread)) {
      if (next.category === col || next.metrics.includes(col) || !next.metrics.includes(Number(key))) {
        delete spread[Number(key)]
        removed = true
      }
    }
    select({ ...next, spread })
    if (next.metrics.length > 1 && style.legend === 'off') change({ ...style, legend: 'top' })
    focus(undefined)
    tell(removed ? '列的用途已改变，相关误差线已取消。' : '')
  }
  function apply(value: string, header?: boolean) {
    try {
      const area = chooseArea(value, sheet)
      const next = chooseColumns(book, evaluate, area, header)
      const changedArea = rangeName(area) !== rangeName(fields.area)
      if (!changedArea) {
        next.category = fields.category
        next.metrics = fields.metrics
        next.spread = fields.spread
      } else {
        update({
          ...defaultRules(),
          kind: rules.kind,
          completeOnly: rules.completeOnly,
          excluded: rules.excluded,
        })
        change((s) => ({
          ...s,
          minimum: '',
          maximum: '',
          legend: s.legend === 'off' && next.metrics.length > 1 ? 'top' : s.legend,
        }))
      }
      choose(next)
      rangeText(rangeName(area))
      explain('')
    } catch (e) {
      rangeText(value)
      explain(errorText(e))
    }
  }
  function patch(value: Partial<Rules>) {
    tell('')
    update((prev) => ({ ...prev, ...value }))
  }
  function display(value: Partial<Presentation>) {
    tell('')
    change((prev) => ({ ...prev, ...value }))
  }
  function navigate(next: Tab) {
    turn(next)
    requestAnimationFrame(() => editor.current?.scrollTo({ top: 0 }))
  }
  function inspect(pos: Position) {
    focus(pos)
    navigate('audit')
  }
  function dismiss() {
    if (phase === 'raster') process.current?.abort()
    else if (!phase) close()
  }
  async function save(format: 'svg' | 'png') {
    if (!figure || problem || process.current || !live()) return
    const controller = new AbortController()
    process.current = controller
    const name = fileStem(style.title.trim() || labels[rules.kind]) + '.' + format
    tell('')
    try {
      wait(format === 'png' ? 'raster' : 'saving')
      const bytes =
        format === 'png' ? await png(figure, dpi, controller.signal) : new TextEncoder().encode(figure.xml)
      controller.signal.throwIfAborted()
      if (!live()) return
      wait('saving')
      await platform.saveFile(name, format === 'png' ? 'image/png' : 'image/svg+xml', bytes)
      if (live()) tell('已另存 ' + name)
    } catch (e) {
      const cancelled =
        controller.signal.aborted ||
        (e instanceof Error &&
          (e.name === 'AbortError' ||
            ('code' in e && e.code === 'CANCELLED') ||
            /取消保存/.test(e.message)))
      if (live()) tell(cancelled ? '已取消，制图设置仍保留。' : errorText(e))
    } finally {
      if (live()) wait(undefined)
      process.current = undefined
    }
  }
  function slides() {
    if (!draft || !('deck' in draft) || busy || problem || !live()) return
    close()
    studio.start(draft.title, draft.deck)
  }
  const viewing = !narrow || tab === 'view'
  const status = problem || message
  return (
    <div className="lyfig-root">
      <Dialog
        wide
        title="表格制图"
        onClose={dismiss}
        footer={
          <>
            {(status || busy) && (
              <span className="lyfig-status" role={problem ? 'alert' : 'status'}>
                {phase === 'raster'
                  ? '正在生成高分辨率 PNG'
                  : phase === 'saving'
                    ? '请在系统窗口选择保存位置'
                    : status}
              </span>
            )}
            {busy ? (
              phase === 'raster' && (
                <Button tone="outline" onClick={dismiss}>
                  停止
                </Button>
              )
            ) : !viewing ? (
              <Button
                icon={Picture}
                tone="primary"
                disabled={!figure || !!problem}
                onClick={() => navigate('view')}
              >
                查看图表
              </Button>
            ) : (
              <>
                <Button
                  icon={Present}
                  tone="outline"
                  disabled={!draft || !('deck' in draft) || !!problem}
                  title={draft && 'reason' in draft ? draft.reason : '生成独立的可编辑演示'}
                  onClick={slides}
                >
                  转为演示
                </Button>
                <Button
                  icon={FileImage}
                  tone="soft"
                  disabled={!figure || !!problem || pngLimit}
                  onClick={() => void save('png')}
                >
                  保存 PNG
                </Button>
                <Button
                  icon={Download}
                  tone="primary"
                  disabled={!figure || !!problem}
                  onClick={() => void save('svg')}
                >
                  保存 SVG
                </Button>
              </>
            )}
          </>
        }
      >
        <div className="lyfig-work">
          <div className="lyfig-top">
            <div>
              <strong>{sheet.name}</strong>
              <span>{rangeName(fields.area)}</span>
              {result?.data && (
                <small>
                  {result.points} 个数值 · {result.data.series.length} 个系列
                </small>
              )}
            </div>
            <KindPicker
              value={rules.kind}
              choose={(kind) => {
                if (!busy) patch({ kind })
              }}
            />
          </div>
          <nav className="lyfig-tabs" aria-label="制图设置">
            {(Object.keys(titles) as Tab[])
              .filter((id) => narrow || id !== 'view')
              .map((id) => (
                <button
                  type="button"
                  key={id}
                  disabled={busy}
                  aria-pressed={tab === id}
                  onClick={() => navigate(id)}
                >
                  {titles[id]}
                </button>
              ))}
          </nav>
          {tab !== 'view' && (
            <div className="lyfig-controls" ref={editor}>
              <fieldset disabled={busy}>
                {tab === 'data' ? (
                  <FieldPicker
                    selection={selection}
                    used={used}
                    fields={fields}
                    select={choose}
                    range={range}
                    setRange={(value) => {
                      rangeText(value)
                      explain('')
                      tell('')
                    }}
                    apply={apply}
                    rules={rules}
                    patch={patch}
                    parseText={parseText}
                    parse={(value) => {
                      parse(value)
                      tell('')
                    }}
                  />
                ) : tab === 'style' ? (
                  <Appearance
                    style={style}
                    apply={display}
                    rules={rules}
                    patch={patch}
                    fields={fields}
                    dpi={dpi}
                    changeDpi={(value) => {
                      changeDpi(value)
                      tell('')
                    }}
                  />
                ) : source && result ? (
                  <AuditPanel
                    source={source}
                    result={result}
                    position={position}
                    inspect={inspect}
                    locate={locate}
                  />
                ) : (
                  <p>{problem || '正在核对单元格…'}</p>
                )}
                {source?.pivot && (
                  <p className={source.stale ? 'lyfig-warn' : 'lyfig-muted'}>透视报表 · {source.pivot}</p>
                )}
                {!viewing && !!notices.length && (
                  <div className="lyfig-notes">
                    {notices.map((n) => (
                      <p key={n}>{n}</p>
                    ))}
                  </div>
                )}
              </fieldset>
            </div>
          )}
          {viewing && (
            <section className="lyfig-stage" aria-label="图表预览">
              {figure && source && result?.data && !problem ? (
                <Preview figure={figure} source={source} data={result.data} dpi={dpi} inspect={inspect} />
              ) : (
                <div className="lyfig-empty">
                  <ClipboardCheck size={28} />
                  <b>{problem || '正在核对选中的数据…'}</b>
                  {source && result && problem && (
                    <Button tone="soft" onClick={() => navigate('audit')}>
                      查看原始读数
                    </Button>
                  )}
                </div>
              )}
              <div className="lyfig-notes">
                {notices.map((n) => (
                  <p key={n}>{n}</p>
                ))}
                {draft && (
                  <p>
                    {'reason' in draft
                      ? draft.reason
                      : '转为演示将按主题重新排版。备注会记录工作表名称和选区，不改动原件。'}
                  </p>
                )}
              </div>
            </section>
          )}
        </div>
      </Dialog>
    </div>
  )
}
