import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Copy, FileText, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import { scope, useStoreStatus } from '../../../core/app'
import { useMedia } from '../../../ui/media'
import { errorText, type Workbook } from '../../model'
import { Button, Dialog, useCopy, useStudio } from '../../shared'
import type { Calculate } from '../analysis'
import { areaOf, bounds } from '../print-cards/source'
import { reportStatus } from '../pivot-workbook'
import { rangeName, type Range } from '../ranges'
import { fillText, type WordTemplate } from '../word-merge'
import { Mapping, Rows } from './Controls'
import { deliver, limit, type Output } from './deliver'
import { Proof } from './Proof'
import { duplicateRows, scan, setup, type List, type Entry } from './roster'
import './merge.css'

type Props = {
  book: Workbook
  selection?: Range
  evaluate: Calculate
  template: WordTemplate
  title: string
  close: () => void
  remove: () => void
}
type Loaded = { ticket: object; list?: List; error?: string }
const cancelled = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'AbortError' || ('code' in e && e.code === 'CANCELLED') || /取消保存/.test(e.message))

export default function WordMerge({ book, selection, evaluate, template, title, close, remove }: Props) {
  const studio = useStudio()
  const [owner] = useState(studio.scope)
  const copy = useCopy()
  const sheet = book.sheets[book.active]
  const used = useMemo(() => bounds(sheet), [sheet])
  const [plan, change] = useState(() => setup(sheet, evaluate, template.keys, selection ?? used))
  const [range, enter] = useState(() => rangeName(plan.area))
  const [inputError, warn] = useState('')
  const [loaded, setLoaded] = useState<Loaded>()
  const [manual, pick] = useState<Set<number>>()
  const [row, inspect] = useState<number>()
  const [tab, go] = useState<'fields' | 'rows' | 'preview'>('fields')
  const [plain, textOnly] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [fault, report] = useState('')
  const [status, progress] = useState('')
  const controller = useRef<AbortController | null>(null)
  const live = useRef(true)
  const exit = useRef(close)
  exit.current = close
  const narrow = useMedia('(max-width:760px)')
  const ticket = useMemo(() => ({ plan, sheet, evaluate }), [plan, sheet, evaluate])
  const dirty = range.trim().toUpperCase() !== rangeName(plan.area)
  const current = loaded?.ticket === ticket && !dirty && !inputError ? loaded : undefined
  const list = current?.list
  const missing = plan.bindings.filter((b) => b.column < 0).length
  const ready = Boolean(list) && !missing
  const active = list?.entries.find((e) => e.row === row) ?? list?.entries[0]
  const index = list && active ? list.entries.indexOf(active) : -1
  const chosen = useMemo(
    () =>
      list && ready ? list.entries.filter((e) => !e.problems.length && (!manual || manual.has(e.row))) : [],
    [list, manual, ready],
  )
  const ids = useMemo(() => new Set(chosen.map((e) => e.row)), [chosen])
  const repeats = useMemo(() => duplicateRows(chosen), [chosen])
  const blocked = list?.entries.filter((e) => e.problems.length).length ?? 0
  const empty = chosen.filter((e) => e.blanks.length).length
  const units = chosen.filter((e) => e.units.length).length
  const marked = !!active && ids.has(active.row)
  const canSave = marked && active && !limit(template, [active], 'current')
  const tooLarge = useMemo(() => (chosen.length ? limit(template, chosen, 'zip') : ''), [template, chosen])
  const problem = inputError || (dirty ? '请应用修改后的范围。' : current?.error) || fault
  const action =
    plan.area.top === plan.area.bottom
      ? '范围需含一行表头和至少一行数据。'
      : missing
        ? '待匹配 ' + missing + ' 项'
        : !list
          ? ''
          : !list.entries.length
            ? '范围内没有数据行'
            : [
                '勾选 ' + chosen.length + ' / ' + list.entries.length,
                blocked && '待修正 ' + blocked,
                repeats.size && '同名 ' + repeats.size,
                empty && '留空 ' + empty,
                units && '核对单位 ' + units,
              ]
                .filter(Boolean)
                .join(' · ')
  const busy = !!status
  const saving = status === '等待保存…'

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
    const timer = setTimeout(() => {
      void scan(sheet, evaluate, plan, stop.signal)
        .then((list) => {
          if (!stop.signal.aborted) setLoaded({ ticket, list })
        })
        .catch((e) => {
          if (!stop.signal.aborted) setLoaded({ ticket, error: errorText(e) })
        })
    }, 20)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [ticket, sheet, evaluate, plan])
  function apply(raw: string) {
    enter(raw)
    report('')
    try {
      const area = areaOf(raw, sheet)
      if (area.top === area.bottom) throw Error('请选择含表头和数据的多行范围。')
      const label = rangeName(area)
      enter(label)
      warn('')
      if (label === rangeName(plan.area)) return
      const sameHeaders =
        area.top === plan.area.top && area.left === plan.area.left && area.right === plan.area.right
      change(sameHeaders ? { ...plan, area } : setup(sheet, evaluate, template.keys, area))
      pick((previous) =>
        previous ? new Set(sameHeaders ? [...previous].filter((n) => n <= area.bottom) : []) : undefined,
      )
      inspect(undefined)
      go('fields')
    } catch (e) {
      warn(errorText(e))
    }
  }
  function toggle(row: number) {
    const selected = new Set(ids)
    if (selected.has(row)) selected.delete(row)
    else selected.add(row)
    pick(selected)
    report('')
  }
  function open(entry: Entry) {
    inspect(entry.row)
    report('')
    if (narrow) go('preview')
  }
  async function save(kind: Output) {
    if (controller.current || !ready || !chosen.length || !active || (kind === 'current' && !canSave))
      return
    const task = new AbortController()
    controller.current = task
    const guard = () => {
      task.signal.throwIfAborted()
      if (!live.current || owner !== scope() || !useStoreStatus.getState().ready)
        throw Error('本机工作区已切换，请重新打开名单。')
    }
    report('')
    progress('正在准备…')
    try {
      await deliver(
        kind,
        template,
        kind === 'current' ? [active] : chosen,
        title,
        studio.save,
        guard,
        progress,
      )
    } catch (e) {
      if (live.current && !cancelled(e) && !task.signal.aborted) report(errorText(e))
    } finally {
      controller.current = null
      if (live.current) progress('')
    }
  }
  const fields = tab === 'fields'
  const preview = !narrow || tab === 'preview'
  const controls = !narrow || tab !== 'preview'
  const summary = problem || action || (current ? '' : '正在核对…')
  return (
    <Dialog
      title="批量通知与套打"
      wide
      onClose={() => {
        if (!busy) close()
        else if (!saving) controller.current?.abort()
      }}
      footer={
        <div className="wm-footer">
          {busy ? (
            <>
              <span role="status">{status}</span>
              <Button disabled={saving} onClick={() => controller.current?.abort()}>
                停止
              </Button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={
                  problem || missing || blocked
                    ? 'wm-alert'
                    : repeats.size || empty || units
                      ? 'wm-note'
                      : ''
                }
                onClick={() => go(missing || !list ? 'fields' : 'rows')}
                aria-live="polite"
                title="查看核对结果"
              >
                {summary}
              </button>
              <div>
                <Button disabled={!chosen.length} onClick={() => void save('csv')}>
                  通知清单
                </Button>
                <Button tone="outline" disabled={!canSave} onClick={() => void save('current')}>
                  当前 Word
                </Button>
                <Button
                  tone="primary"
                  disabled={!chosen.length || !!tooLarge}
                  onClick={() => void save('zip')}
                >
                  套打 ZIP{chosen.length ? ' · ' + chosen.length : ''}
                </Button>
              </div>
            </>
          )}
        </div>
      }
    >
      <fieldset disabled={busy} className="wm-work">
        {(controls || dirty) && (
          <div className="wm-sheet">
            <div className="wm-top">
              <FileText aria-hidden size={18} />
              <strong title={template.name}>{template.name}</strong>
              <Button icon={ArrowLeft} label="移除模板" onClick={remove}>
                返回通知
              </Button>
            </div>
            <div className="wm-range">
              <label>
                <span>{narrow ? '表头在第 ' + (plan.area.top + 1) + ' 行' : '名单范围'}</span>
                <input
                  aria-label="名单范围"
                  value={range}
                  onChange={(e) => {
                    enter(e.target.value)
                    warn('')
                    report('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      apply(range)
                    }
                  }}
                />
              </label>
              <Button tone="outline" disabled={!dirty && !inputError} onClick={() => apply(range)}>
                应用
              </Button>
              <Button onClick={() => apply(rangeName(used))}>全表</Button>
              <small title={sheet.name}>
                {sheet.name} · 第 {plan.area.top + 1} 行作表头
              </small>
            </div>
          </div>
        )}
        {sheet.pivot && <p className="wm-alert">透视表 · {reportStatus(book, sheet.pivot)}</p>}
        {tooLarge && (
          <p role="alert" className="lyx-error">
            {tooLarge}
          </p>
        )}
        <div className="wm-main">
          <div className="wm-tabs" role="group" aria-label="套打核对">
            <Button aria-pressed={fields} onClick={() => go('fields')}>
              字段 {plan.bindings.length}
            </Button>
            <Button aria-pressed={!fields && controls} onClick={() => go('rows')}>
              名单{list ? ' ' + list.entries.length : ''}
            </Button>
            {narrow && (
              <Button aria-pressed={tab === 'preview'} onClick={() => go('preview')}>
                预览
              </Button>
            )}
          </div>
          <div className="wm-layout">
            {controls && (
              <div className="wm-sidebar">
                {fields ? (
                  <Mapping
                    plan={plan}
                    sheet={sheet}
                    evaluate={evaluate}
                    entry={active}
                    change={(p) => {
                      report('')
                      change(p)
                    }}
                  />
                ) : list ? (
                  <Rows
                    list={list}
                    active={active}
                    duplicates={repeats}
                    chosen={ids}
                    toggle={toggle}
                    open={open}
                    ready={ready}
                    pick={(v) => {
                      pick(v)
                      report('')
                    }}
                  />
                ) : (
                  <p className="wm-help">{summary}</p>
                )}
              </div>
            )}
            {preview && (
              <div className="wm-review" data-zoom={narrow && zoom && !plain}>
                {active && list ? (
                  <>
                    <div className="wm-move">
                      <Button
                        icon={ChevronLeft}
                        label="上一条"
                        disabled={index <= 0}
                        onClick={() => open(list.entries[index - 1])}
                      />
                      <span>第 {active.row + 1} 行</span>
                      <Button
                        icon={ChevronRight}
                        label="下一条"
                        disabled={index >= list.entries.length - 1}
                        onClick={() => open(list.entries[index + 1])}
                      />
                      {narrow && !plain && (
                        <Button
                          icon={zoom ? ZoomOut : ZoomIn}
                          label={zoom ? '适应屏幕' : '放大版面'}
                          onClick={() => setZoom(!zoom)}
                        />
                      )}
                      <Button onClick={() => textOnly(!plain)}>{plain ? '版式' : '文字'}</Button>
                      <Button
                        icon={Copy}
                        label="复制这条通知"
                        disabled={!canSave}
                        onClick={() => void copy(fillText(template.preview, active.record))}
                      />
                    </div>
                    <label className="wm-current">
                      <input
                        type="checkbox"
                        aria-label="勾选当前行"
                        checked={marked}
                        disabled={!ready || !!active.problems.length}
                        onChange={() => toggle(active.row)}
                      />
                      <span title={active.stem + '.docx'}>{active.stem}.docx</span>
                      {repeats.has(active.row) && <small>同名</small>}
                    </label>
                    {active.problems.length > 0 ? (
                      <p className="wm-alert">{active.problems.join('，')}</p>
                    ) : missing > 0 ? (
                      <p className="wm-alert">预览含待匹配的字段。</p>
                    ) : (
                      !!active.blanks.length && (
                        <p className="wm-alert wm-note">{active.blanks.join('、')}留空</p>
                      )
                    )}
                    {active.units.length > 0 && (
                      <p className="wm-alert wm-note">请核对单位 · {active.units.join('，')}</p>
                    )}
                    <Proof key={active.row} entry={active} text={plain} template={template} />
                    <p className="wm-help">
                      {plain ? '纯文字预览。' : '版式示意。'}请在单份 Word 中核对分页、插图和原模板属性。
                    </p>
                  </>
                ) : (
                  <p className="wm-help">{summary}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </fieldset>
    </Dialog>
  )
}
