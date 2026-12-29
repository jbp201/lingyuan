import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Download, FileCheck2, Users } from 'lucide-react'
import { scope, useStoreStatus } from '../../../core/app'
import { platform } from '../../../platform'
import { useMedia } from '../../../ui/media'
import { Button, Dialog, useStudio } from '../../shared'
import { errorText } from '../../model'
import { rangeName } from '../ranges'
import { areaOf, bounds, readList, review, setup } from './source'
import { arrange, firstSheet, preset, sizeText } from './geometry'
import {
  defaultStyle,
  titles,
  type Layout,
  type List,
  type Product,
  type Props,
  type Spec,
  type Style,
} from './model'
import { Bindings, Selection } from './Data'
import { Diagram, Formats, Settings } from './Settings'
import './cards.css'
const Proof = lazy(() => import('./Proof'))

type Tab = 'source' | 'rows' | 'layout' | 'proof'
const tabs: Record<Tab, string> = { source: '字段', rows: '勾选', layout: '纸张', proof: '预览' }
type Reading = { ticket: object; list?: List; error?: string }
type Pick = { ids: Set<number>; skipped: number[] }
const manual = (ids = new Set<number>()): Pick => ({ ids, skipped: [] })
const cancelled = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'AbortError' || ('code' in e && e.code === 'CANCELLED') || /取消保存/.test(e.message))

export default function PrintCards({ book, evaluate, selection, close, locate }: Props) {
  const studio = useStudio()
  const [owner] = useState(studio.scope)
  const sheet = book.sheets[book.active]
  const used = useMemo(() => bounds(sheet), [sheet])
  const [spec, configure] = useState(() => setup(sheet, evaluate, selection ?? used))
  const [range, enter] = useState(() => rangeName(spec.area))
  const [paper, setPaper] = useState(() => preset('tent'))
  const [style, setStyle] = useState(defaultStyle)
  const [{ ids: picked, skipped }, setPicked] = useState<Pick>(manual)
  const [loaded, show] = useState<Reading>()
  const [tab, switchTo] = useState<Tab>('source')
  const [message, tell] = useState('')
  const [invalid, fieldError] = useState('')
  const [error, report] = useState('')
  const [progress, step] = useState('')
  const [saving, wait] = useState(false)
  const [proof, store] = useState<{ list: List; pdf: Product }>()
  const [ready, rendered] = useState(false)
  const [accepted, accept] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  const controller = useRef<AbortController | undefined>(undefined)
  const first = useRef(true)
  const live = useRef(true)
  const exit = useRef(close)
  exit.current = close
  const narrow = useMedia('(max-width:765px)')
  const ticket = useMemo(() => ({ spec, book, evaluate }), [spec, book, evaluate])
  const dirty = range.trim().toUpperCase() !== rangeName(spec.area)
  const current = loaded?.ticket === ticket && !dirty && !invalid ? loaded : undefined
  const list = current?.list
  const product = list && proof?.list === list ? proof.pdf : undefined
  const selected = useMemo(() => list?.items.filter((p) => picked.has(p.row)) ?? [], [list, picked])
  const reportRows = useMemo(() => review(selected), [selected])
  const geometry = useMemo(() => {
    try {
      return { value: firstSheet(paper) }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [paper])
  const calculation = useMemo(() => {
    if (!selected.length) return
    try {
      return { plan: arrange(paper, selected) }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [paper, selected])
  const plan = calculation?.plan
  const active = !narrow && tab === 'proof' ? 'layout' : tab
  const visible = !narrow || tab === 'proof'
  const busy = !!progress || saving
  const omitted = skipped.length
    ? '未勾选原表第 ' +
      skipped
        .slice(0, 5)
        .map((r) => r + 1)
        .join('、') +
      (skipped.length > 5 ? ' 等 ' + skipped.length : '') +
      ' 行，请复核名单'
    : ''
  const alerts = [
    omitted,
    reportRows.names && '所选主文字重复 ' + reportRows.names + ' 组',
    reportRows.codes && '编号重复 ' + reportRows.codes + ' 组',
    reportRows.missing && reportRows.missing + ' 行有可选字段留空',
    reportRows.filled && reportRows.filled + ' 行编号已补零',
    ...(product?.alerts ?? []),
  ].filter(Boolean)
  const guard = () => {
    if (!live.current || owner !== scope() || !useStoreStatus.getState().ready)
      throw Error('本机工作区已经切换。')
  }
  const problem =
    invalid ||
    (dirty ? '请应用输入的范围。' : current?.error) ||
    geometry.error ||
    calculation?.error ||
    error
  function clear() {
    store(undefined)
    rendered(false)
    accept(false)
    report('')
    tell('')
  }
  function navigate(target: Tab) {
    switchTo(target)
    requestAnimationFrame(() => editor.current?.scrollTo({ top: 0 }))
  }
  useEffect(() => {
    live.current = true
    const leave = () => {
      live.current = false
      controller.current?.abort()
      exit.current()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      live.current = false
      controller.current?.abort()
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [])
  useEffect(() => {
    const stop = new AbortController()
    const timer = window.setTimeout(() => {
      void readList(book, evaluate, spec, stop.signal)
        .then((value) => {
          if (stop.signal.aborted || !live.current) return
          const init = first.current && !!selection
          first.current = false
          setPicked((previous) => {
            const ids = new Set(
              value.items
                .filter((p) => !p.issues.length && (init || previous.ids.has(p.row)))
                .map((p) => p.row),
            )
            const excluded = init
              ? value.items.filter((item) => item.issues.length).map((p) => p.row)
              : [...previous.ids].filter((row) => !ids.has(row))
            return { ids, skipped: [...new Set([...previous.skipped, ...excluded])] }
          })
          show({ ticket, list: value })
        })
        .catch((e) => {
          if (!stop.signal.aborted && live.current) show({ ticket, error: errorText(e) })
        })
    }, 30)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [book, evaluate, spec, ticket, !!selection])

  function change(next: Spec) {
    clear()
    configure(next)
  }
  function apply(text: string, header?: boolean) {
    enter(text)
    try {
      const area = areaOf(text, sheet)
      const next = setup(sheet, evaluate, area, header)
      if (rangeName(area) === rangeName(spec.area)) {
        if (spec.mapping.primary >= 0 || next.mapping.primary < 0) next.mapping = spec.mapping
        next.digits = spec.digits
      } else {
        setPicked(manual())
        first.current = false
      }
      enter(rangeName(area))
      fieldError('')
      change(next)
    } catch (e) {
      fieldError(errorText(e))
    }
  }
  function rows(ids: Set<number>) {
    clear()
    setPicked(manual(ids))
  }
  function layout(value: Layout) {
    clear()
    setPaper(value)
  }
  function patch(value: Partial<Style>) {
    clear()
    setStyle((s) => ({ ...s, ...value }))
  }
  function dismiss() {
    if (saving) return
    if (controller.current) {
      controller.current.abort()
      return
    }
    close()
  }
  async function produce() {
    if (!list || !plan || busy || controller.current || dirty) return
    const stop = new AbortController()
    controller.current = stop
    clear()
    step('准备本机字体和页面')
    try {
      guard()
      const { createPdf } = await import('./pdf')
      stop.signal.throwIfAborted()
      guard()
      const pdf = await createPdf({ title: titles[paper.template], style, plan }, stop.signal, (text) => {
        if (!stop.signal.aborted && live.current) step(text)
      })
      stop.signal.throwIfAborted()
      guard()
      store({ list, pdf })
      if (narrow) navigate('proof')
    } catch (e) {
      if (live.current) {
        if (stop.signal.aborted) tell('已停止生成，先前的勾选和版式保留。')
        else report(errorText(e))
      }
    } finally {
      if (live.current) step('')
      if (controller.current === stop) controller.current = undefined
    }
  }
  async function save() {
    if (!product || !ready || busy || (!!alerts.length && !accepted)) return
    wait(true)
    tell('')
    report('')
    try {
      guard()
      const filename = product.decision.title + '.pdf'
      await platform.saveFile(filename, 'application/pdf', product.bytes)
      guard()
      tell('已另存 ' + filename + '。请选择 A4、实际大小或 100% 打印。')
    } catch (e) {
      if (live.current) {
        if (cancelled(e)) tell('已取消保存，预览仍保留。')
        else report(errorText(e))
      }
    } finally {
      if (live.current) wait(false)
    }
  }
  async function calibrate() {
    if (!geometry.value || controller.current || busy) return
    const stop = new AbortController()
    controller.current = stop
    report('')
    tell('')
    step('准备空白校准页')
    try {
      guard()
      const { calibration } = await import('./calibration')
      stop.signal.throwIfAborted()
      guard()
      const bytes = await calibration(paper, stop.signal, (text) => {
        if (!stop.signal.aborted && live.current) step(text)
      })
      stop.signal.throwIfAborted()
      guard()
      step('')
      wait(true)
      await platform.saveFile('A4 空白校准页.pdf', 'application/pdf', bytes)
      guard()
      tell('已另存空白校准页。请在 A4 白纸上按实际大小 100% 试印。')
    } catch (e) {
      if (live.current) {
        if (stop.signal.aborted || cancelled(e)) tell('已取消空白校准页。')
        else report(errorText(e))
      }
    } finally {
      if (live.current) {
        step('')
        wait(false)
      }
      if (controller.current === stop) controller.current = undefined
    }
  }
  const status = progress || (saving ? '请在系统中选择保存位置' : message || error || problem)
  return (
    <div className="lycard-root">
      <Dialog
        title="名单制卡"
        wide
        onClose={dismiss}
        footer={
          <>
            <div role={problem && !message && !busy ? 'alert' : 'status'} className="lycard-status">
              {status ||
                (plan
                  ? '已选 ' +
                    plan.people +
                    ' 行 · ' +
                    plan.count +
                    ' 张 · A4 共 ' +
                    plan.pages.length +
                    ' 页'
                  : list
                    ? '已选 ' + selected.length + ' 行，请勾选需要的记录。'
                    : '正在读取名单…')}
            </div>
            {busy ? (
              progress && (
                <Button tone="outline" onClick={dismiss}>
                  停止
                </Button>
              )
            ) : !selected.length && active !== 'rows' ? (
              <Button tone="primary" icon={Users} disabled={!list} onClick={() => navigate('rows')}>
                去勾选
              </Button>
            ) : product && visible ? (
              <Button
                tone="primary"
                icon={Download}
                disabled={!ready || (!!alerts.length && !accepted)}
                onClick={() => void save()}
              >
                另存 PDF
              </Button>
            ) : product ? (
              <Button tone="primary" icon={ArrowRight} onClick={() => navigate('proof')}>
                查看 PDF
              </Button>
            ) : (
              <Button
                tone="primary"
                icon={FileCheck2}
                disabled={!plan || !!invalid || dirty}
                onClick={() => void produce()}
              >
                生成预览
              </Button>
            )}
          </>
        }
      >
        <div className="lycard-work" data-view={active}>
          <div className="lycard-top">
            <div>
              <strong>{sheet.name}</strong>
              <small>{rangeName(spec.area)}</small>
            </div>
            <Formats
              paper={paper}
              choose={(kind) => {
                if (!busy) {
                  layout(preset(kind))
                  patch({ target: 0, align: 'auto' })
                }
              }}
            />
          </div>
          <nav className="lycard-tabs" aria-label="名单制卡步骤">
            {(Object.keys(tabs) as Tab[])
              .filter((t) => narrow || t !== 'proof')
              .map((t) => (
                <button key={t} disabled={busy} aria-pressed={active === t} onClick={() => navigate(t)}>
                  {tabs[t]}
                  {t === 'rows' && ' ' + selected.length}
                </button>
              ))}
          </nav>
          {active !== 'proof' && (
            <div className="lycard-controls" ref={editor}>
              <fieldset disabled={busy}>
                {omitted && list && (
                  <p className="lycard-alert">{omitted}。更换字段后，原先缺值或报错的行需重新勾选。</p>
                )}
                {active === 'source' ? (
                  <Bindings
                    spec={spec}
                    selected={selected}
                    used={used}
                    selection={selection}
                    range={range}
                    setRange={(value) => {
                      enter(value)
                      fieldError('')
                      tell('')
                      report('')
                    }}
                    change={change}
                    apply={apply}
                    showRows={() => navigate('rows')}
                  />
                ) : active === 'layout' ? (
                  <Settings
                    paper={paper}
                    style={style}
                    set={layout}
                    patch={patch}
                    geometry={geometry.value}
                    calibrate={() => void calibrate()}
                  />
                ) : list ? (
                  <Selection list={list} picked={picked} select={rows} locate={locate} />
                ) : (
                  <p>{problem || '正在读取…'}</p>
                )}
                {active !== 'layout' && list && (
                  <p className="lycard-muted">
                    候选 {list.items.length} 行 · 略过空行 {list.blank}、汇总行 {list.totals}。
                    {list.pivot ? '透视表 · ' + list.pivot : ''}
                  </p>
                )}
                {active === 'rows' && (
                  <p className="lycard-muted">
                    按原表顺序排印，不合并同名记录。缺主文字或映射格有错误的行不能勾选。点击定位会返回工作表。
                  </p>
                )}
              </fieldset>
            </div>
          )}
          {visible && (
            <section className="lycard-stage" aria-label="A4 印刷预览">
              <div className="lycard-heading">
                <b>{product ? '实际 PDF' : '格位示意'}</b>
                {geometry.value && (
                  <span>
                    {sizeText(paper)} · {geometry.value.capacity} 格 / 页
                  </span>
                )}
              </div>
              {product ? (
                <Suspense fallback={<div className="lycard-empty">准备 PDF 预览…</div>}>
                  <Proof
                    product={product}
                    flags={reportRows.flags}
                    ready={rendered}
                    reset={() => {
                      clear()
                      navigate('layout')
                    }}
                  />
                </Suspense>
              ) : geometry.value ? (
                <Diagram geometry={geometry.value} paper={paper} people={selected.length} />
              ) : (
                <div className="lycard-empty">{geometry.error}</div>
              )}
              <div className="lycard-guidance">
                {!!alerts.length && <p className="lycard-alert">{alerts.join('。')}</p>}
                {product && !!alerts.length && (
                  <label className="lycard-check">
                    <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
                    已核对以上提示，按所选行输出
                  </label>
                )}
                <p>
                  {paper.template === 'tent' ? '沿中线对折，字面朝外。' : ''}
                  {product
                    ? 'A4 原大 100% 试印。'
                    : '只在本机排版。生成预览后可逐页核对成品，不会直接打印。'}
                </p>
              </div>
            </section>
          )}
        </div>
      </Dialog>
    </div>
  )
}
