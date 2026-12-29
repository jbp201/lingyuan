import { useEffect, useMemo, useState } from 'react'
import {
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  LoaderCircle,
  RefreshCw,
  TableProperties,
} from 'lucide-react'
import { errorText, type Workbook } from '../model'
import { Button, Dialog, Empty, Tabs, useStudio } from '../shared'
import { sheetName } from './delimited'
import { calculator } from './formula'
import { parseRange, rangeName, type Range } from './ranges'
import type { PivotRecipe } from './pivot-model'
import { pivotHeaders, pivotRange, rebindRecipe, recommended } from './pivot-fields'
import type { PivotResult } from './pivot'
import { computePivot, type PivotTask } from './pivot-job'
import { applyPivot, destinationIssue, publicReport, sourceIndex } from './pivot-workbook'
import { PivotFields } from './PivotFields'
import { PivotDetails, PivotPreview, type Position } from './PivotPreview'
import { PivotChanges } from './PivotChanges'
import { PivotLibrary } from './PivotLibrary'
import './pivot.css'

export type PivotDraft = {
  ownerId?: string
  source: number
  sheetId?: string
  sourceName: string
  recipe: PivotRecipe
  copy: boolean
  name: string
}

type Props = {
  workId: string
  resume?: PivotDraft
  book: Workbook
  selection?: Range
  mode: 'edit' | 'refresh' | 'detail'
  initial: Position
  apply: (book: Workbook) => void
  close: () => void
  locate: (sheet: number, row: number, col: number, draft?: PivotDraft) => void
}
type Answer = PivotTask & { result?: PivotResult; error?: string }

function initialSettings(book: Workbook, selection?: Range, resume?: PivotDraft) {
  const report = book.sheets[book.active].pivot
  if (!report && !resume) return { source: book.active, recipe: recommended(book, book.active, selection) }
  const source = resume?.source ?? sourceIndex(book, report!)
  const recipe = resume?.recipe ?? report!.recipe
  if (source < 0) return { source, recipe }
  const sheet = book.sheets[source]
  const range = { ...recipe.range }
  if (recipe.extend) range.bottom = Math.max(range.top, sheet.rows.length - 1)
  const headers = pivotHeaders(sheet, range, calculator(book), source)
  return { source, recipe: rebindRecipe(recipe, range, headers) }
}

function ExportReport({ result, name, close }: { result: PivotResult; name: string; close: () => void }) {
  const { save } = useStudio()
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  const data = publicReport(result, name)
  async function download() {
    if (busy) return
    wait(true)
    warn('')
    try {
      const { writeReport } = await import('./excel')
      const bytes = await writeReport(data)
      await save(data.name, 'xlsx', bytes)
      close()
    } catch (reason) {
      warn(errorText(reason))
    } finally {
      wait(false)
    }
  }
  return (
    <Dialog
      title="仅导出报表"
      onClose={() => {
        if (!busy) close()
      }}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            返回
          </Button>
          <Button
            icon={busy ? LoaderCircle : Download}
            tone="primary"
            onClick={() => void download()}
            disabled={busy}
          >
            {busy ? '正在生成…' : '导出 XLSX'}
          </Button>
        </>
      }
    >
      <div className="lyx-pv-export">
        <strong>{data.name}.xlsx</strong>
        <p>
          只交付当前预览的全部汇总结果，共 {data.rows.length} 行、{data.rows[0].length}{' '}
          列，不含源明细、其他工作表和筛选配置。
        </p>
        <p>
          Excel 文件是普通数值报表。需要继续调整字段或刷新数据，请先生成报表并保留灵元作品或导出 .lywork
          作品包。
        </p>
        <small>分组名称和汇总值会随报表交付。分享前请检查是否包含不应公开的信息。</small>
        {problem && (
          <p className="lyx-error" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export default function PivotReport({
  workId,
  book,
  selection,
  mode,
  initial,
  apply,
  locate,
  close,
  resume,
}: Props) {
  const { notify } = useStudio()
  const owner = book.sheets[book.active]
  const pivot = owner.pivot
  const [original] = useState(() => initialSettings(book, selection, resume))
  const [index, setSource] = useState(original.source)
  const [recipe, edit] = useState<PivotRecipe>(original.recipe)
  const [range, editRange] = useState(rangeName(original.recipe.range))
  const [panel, view] = useState<'fields' | 'preview'>(mode === 'edit' || index < 0 ? 'fields' : 'preview')
  const [name, rename] = useState(
    () =>
      resume?.name ??
      sheetName(
        pivot
          ? owner.name.slice(0, 28) + ' 副本'
          : original.recipe.columns?.period === 'month'
            ? '单位月报'
            : '透视报表',
        book.sheets,
      ),
  )
  const [copy, saveNew] = useState(!pivot || !!pivot.modified || !!resume?.copy)
  const [overwrite, allow] = useState(false)
  const [answer, set] = useState<Answer>()
  const [problem, warn] = useState('')
  const [entry] = useState(() => (mode === 'detail' ? initial : undefined))
  const [detail, inspect] = useState<Position | undefined>(entry)
  const [library, browse] = useState(false)
  const [download, exporting] = useState(false)
  const [comparing, compare] = useState(false)
  const source = book.sheets[index]
  const pending = range.trim().toUpperCase() !== rangeName(recipe.range)
  const headers = useMemo(
    () => (source ? pivotHeaders(source, recipe.range, calculator(book), index) : []),
    [book, index, source, recipe.range],
  )
  const fresh =
    answer && answer.book === book && answer.recipe === recipe && answer.sourceIndex === index && !pending
      ? answer
      : undefined
  const result = fresh?.result
  const issue = !source ? '请为报表指定明细来源。' : pending ? '请先应用新的明细范围。' : fresh?.error
  const waiting = !issue && !result
  const target = copy ? undefined : book.active
  const destination = { target, name: copy ? name.trim() : owner.name, overwrite }
  const blocked = result ? destinationIssue(book, result, destination) : ''
  const unsaved = !!resume || !pivot || recipe !== original.recipe || index !== original.source || copy

  useEffect(() => {
    if (!source || pending) return
    const controller = new AbortController()
    const task = { book, sourceIndex: index, recipe }
    const timer = setTimeout(
      () => {
        void computePivot(task, controller.signal).then(
          (result) => {
            if (!controller.signal.aborted) set({ ...task, result })
          },
          (error) => {
            if (!controller.signal.aborted) set({ ...task, error: errorText(error) })
          },
        )
      },
      mode === 'detail' ? 0 : 110,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [book, index, source, recipe, pending, mode])

  function update(next: PivotRecipe) {
    warn('')
    allow(false)
    if (next.extend && !recipe.extend && source && !pending) {
      const range = { ...next.range, bottom: Math.max(next.range.top, source.rows.length - 1) }
      next = { ...next, range }
      editRange(rangeName(range))
    }
    edit(next)
  }
  function bind(next: PivotRecipe, sourceIndex: number, different: boolean) {
    const sheet = book.sheets[sourceIndex]
    if (!sheet || sheet.pivot) return
    const options = pivotHeaders(sheet, next.range, calculator(book), sourceIndex)
    setSource(sourceIndex)
    const bound = rebindRecipe(next, next.range, options, different)
    editRange(rangeName(bound.range))
    warn('')
    allow(false)
    edit(bound)
  }
  function choose(next: number) {
    if (!book.sheets[next]) return
    bind({ ...recipe, range: pivotRange(book.sheets[next]), extend: true }, next, true)
  }
  function reset() {
    if (!source) return
    const chosen = pending ? parseRange(range) : recipe.range
    const next = recommended(book, index, chosen ?? undefined)
    bind({ ...next, extend: pending ? next.extend : recipe.extend }, index, false)
  }
  function reuse(from: number) {
    const prior = book.sheets[from]?.pivot
    if (!prior || !source) return
    bind(
      { ...prior.recipe, range: recipe.range, extend: recipe.extend },
      index,
      source.sheetId !== prior.sourceId,
    )
  }
  function applyRange(full: boolean) {
    if (!source) return
    const area = full ? pivotRange(source) : parseRange(range)
    if (!area || area.top >= area.bottom || area.top >= source.rows.length - 1) {
      warn('请填写包含表头和明细的有效区域，例如 A1:G20。')
      return
    }
    bind({ ...recipe, range: area, extend: full }, index, false)
  }
  function save() {
    if (!result || blocked) return
    try {
      const next = applyPivot(book, result, destination)
      apply(next)
      notify((copy ? '已生成「' : '已更新「') + next.sheets[next.active].name + '」，本次修改可撤销。')
    } catch (error) {
      warn(errorText(error))
    }
  }
  const direct = !!entry && detail === entry
  const validDetail =
    detail &&
    result &&
    result.bands[detail.row - 1] &&
    result.slots[detail.col - result.dimensions] &&
    (!direct ||
      (owner.rows[detail.row]?.[detail.col] === result.rows[detail.row]?.[detail.col] &&
        owner.rows[0]?.[detail.col] === result.rows[0]?.[detail.col] &&
        result.recipe.rows.every((_, i) => owner.rows[detail.row]?.[i] === result.rows[detail.row]?.[i])))
  return (
    <Dialog
      title={pivot ? '调整透视报表' : '新建透视报表'}
      onClose={close}
      wide
      footer={
        <div className="lyx-pv-actions" data-panel={panel}>
          <Button tone="outline" icon={Download} disabled={!result} onClick={() => exporting(true)}>
            仅导出报表
          </Button>
          <Button className="lyx-pv-next" tone="primary" onClick={() => view('preview')}>
            查看预览
          </Button>
          <Button
            className="lyx-pv-apply"
            tone="primary"
            icon={copy ? TableProperties : RefreshCw}
            disabled={!result || !!blocked}
            onClick={save}
          >
            {copy ? (pivot ? '另存报表' : '生成报表') : '更新本表'}
          </Button>
        </div>
      }
    >
      <div className="lyx-pv-editor" data-panel={panel}>
        <div className="lyx-pv-top">
          <Tabs
            label="透视报表设置"
            options={[
              ['fields', '设置字段'],
              ['preview', '核对结果'],
            ]}
            value={panel}
            onChange={view}
          />
          {pivot && (
            <small>
              上次 {pivot.records} 条 · {new Date(pivot.builtAt).toLocaleDateString()}
            </small>
          )}
        </div>
        <PivotFields
          book={book}
          index={index}
          sourceName={pivot?.sourceName}
          recipe={recipe}
          headers={headers}
          range={range}
          editRange={(value) => {
            warn('')
            editRange(value)
            allow(false)
          }}
          pending={pending}
          applyRange={applyRange}
          choose={choose}
          reuse={reuse}
          library={() => browse(true)}
          reset={reset}
          update={update}
        />
        <div className="lyx-pv-output">
          {pivot && (
            <div className={'lyx-pv-context' + (pivot.modified ? ' lyx-pv-warning' : '')}>
              <span>
                {pivot.modified
                  ? '原表有手动修改。预览依照明细重算，默认保留原表。'
                  : index !== original.source
                    ? '将按新来源重算。请核对表头和筛选条件。'
                    : '上次汇总 ' + pivot.records + ' 条 · ' + new Date(pivot.builtAt).toLocaleString()}
              </span>
              <Button
                icon={GitCompareArrows}
                label="对比原报表"
                disabled={!result}
                onClick={() => compare(true)}
              >
                对比原表
              </Button>
            </div>
          )}
          {direct && result && !validDetail && (
            <p className="lyx-pv-warning">该位置的结果已变化，请先核对并更新报表。</p>
          )}
          {result ? (
            <PivotPreview result={result} inspect={inspect} />
          ) : waiting ? (
            <div className="lyx-pv-empty" role="status">
              <LoaderCircle size={20} className="lyx-spin" />
              本机正在汇总明细…
            </div>
          ) : (
            <Empty icon={FileSpreadsheet} title="暂时无法汇总">
              <p className="lyx-error" role="alert">
                {issue}
              </p>
            </Empty>
          )}
          <div className="lyx-pv-destination">
            {pivot && (
              <label className="lyx-pv-option">
                <input
                  type="checkbox"
                  checked={copy}
                  onChange={(event) => {
                    saveNew(event.currentTarget.checked)
                    allow(false)
                    warn('')
                  }}
                />
                另存为新报表
              </label>
            )}
            {copy ? (
              <input
                aria-label="报表名称"
                value={name}
                maxLength={31}
                onChange={(event) => {
                  rename(event.currentTarget.value)
                  warn('')
                }}
              />
            ) : (
              <strong title={owner.name}>{owner.name}</strong>
            )}
            {pivot?.modified && !copy && (
              <label className="lyx-pv-option lyx-pv-overwrite">
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(event) => allow(event.currentTarget.checked)}
                />
                已核对并同意替换原表的手动修改
              </label>
            )}
          </div>
          {blocked && !(pivot?.modified && !copy && !overwrite) && (
            <p className="lyx-error" role="alert">
              {blocked}
            </p>
          )}
        </div>
        {(problem || issue) && (
          <p className="lyx-pv-settings-error lyx-error" data-explicit={!!problem} role="alert">
            {problem || issue}
          </p>
        )}
        {detail && result && validDetail && (
          <PivotDetails
            result={result}
            position={detail}
            close={() => (direct ? close() : inspect(undefined))}
            locate={(sheet, row, col) =>
              locate(
                sheet,
                row,
                col,
                unsaved
                  ? {
                      ownerId: pivot ? owner.sheetId : undefined,
                      source: index,
                      sheetId: source.sheetId,
                      sourceName: source.name,
                      recipe,
                      name,
                      copy,
                    }
                  : undefined,
              )
            }
            pending={unsaved}
          />
        )}
        {download && result && (
          <ExportReport result={result} name={destination.name} close={() => exporting(false)} />
        )}
        {comparing && result && pivot && (
          <PivotChanges previous={owner} result={result} close={() => compare(false)} inspect={inspect} />
        )}
        {library && (
          <PivotLibrary
            workId={workId}
            current={recipe}
            headers={headers}
            close={() => browse(false)}
            use={(next) => {
              update(next)
              browse(false)
            }}
          />
        )}
      </div>
    </Dialog>
  )
}
