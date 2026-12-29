import { useEffect, useState } from 'react'
import { BookOpenCheck, FileSpreadsheet } from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { listStudioItems } from '../../library'
import type { StudioSummary } from '../../contract'
import { errorText } from '../../model'
import { usedArea } from '../from-work'
import { loadBook, makeSheet, defaultPlot, type Book } from './sources'
import type { SheetItem, Plot } from './model'
import { PlotFields, gridResult } from './PlotFields'
import { compareRange, type ChangeSet } from './changes'

interface Props {
  initial?: SheetItem
  prior?: Plot
  replace: boolean
  close: () => void
  take: (item: SheetItem, plot: Plot) => void
}
export function BookPicker({ initial, prior, replace, close, take }: Props) {
  const { scope } = useStudio()
  const [list, show] = useState<StudioSummary[]>()
  const [work, choose] = useState(initial?.spec.work ?? '')
  const [query, search] = useState('')
  const [book, open] = useState<Book>()
  const [sheet, tab] = useState(0)
  const [area, range] = useState('')
  const [firstHeader, header] = useState(initial?.spec.firstHeader ?? true)
  const [item, set] = useState<SheetItem>()
  const [plot, update] = useState<Plot>()
  const [changes, compare] = useState<ChangeSet>()
  const [error, fail] = useState('')
  const [retry, again] = useState(0)
  const clear = () => {
    set(undefined)
    update(undefined)
    compare(undefined)
    fail('')
  }
  useEffect(() => {
    let live = true
    void listStudioItems(scope)
      .then((items) => {
        if (live) show(items.filter((row) => row.kind === 'sheet'))
      })
      .catch(() => {
        if (live) fail('无法读取科研办公作品列表。')
      })
    return () => {
      live = false
    }
  }, [scope, retry])
  useEffect(() => {
    clear()
    open(undefined)
    if (!work) return
    const controller = new AbortController()
    const signal = controller.signal
    void loadBook(scope, work, signal)
      .then((value) => {
        if (signal.aborted) return
        const prior =
          initial?.spec.work === work && value.book.sheets[initial.spec.sheet]?.name === initial.sheetName
        const n = prior ? initial!.spec.sheet : value.book.active
        tab(n)
        range(prior ? initial!.spec.area : usedArea(value.book, n))
        open(value)
      })
      .catch((e) => {
        if (!signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [work, retry, scope, initial])
  const result = gridResult(item?.grid, plot)
  function read() {
    if (!book || book.id !== work) return
    clear()
    try {
      const next = makeSheet(book, { work: book.id, sheet, area, firstHeader })
      set(next)
      range(next.spec.area)
      const diff = initial && prior ? compareRange(initial, next, prior) : undefined
      compare(diff)
      update(diff?.keep ?? defaultPlot(next))
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Dialog
      title={replace ? '重选工作簿数据' : '从工作簿选数据'}
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            icon={FileSpreadsheet}
            tone="primary"
            disabled={!item || !plot || !result.value}
            onClick={() => item && plot && result.value && take(item, plot)}
          >
            {replace ? '替换本页材料' : '加入编排'}
          </Button>
        </>
      }
    >
      <div className="lydf-stack">
        <p className="lydf-tip">
          从科研办公读取计算结果。只把展示列写入演示，原工作簿不会修改。生成后演示数据保持独立。
        </p>
        {initial && (
          <small>
            原位置 · {initial.title} · {initial.sheetName}!{initial.spec.area}
            。重选后请检查展示列、结论标题和讲稿。
          </small>
        )}
        {list && list.length > 10 && (
          <input
            type="search"
            aria-label="查找工作簿"
            value={query}
            placeholder="按工作簿名称查找"
            onChange={(e) => search(e.target.value)}
          />
        )}
        <label className="lyx-field">
          科研办公工作簿
          <select
            value={work}
            onChange={(e) => {
              clear()
              open(undefined)
              choose(e.target.value)
            }}
          >
            <option value="">请选择工作簿</option>
            {list
              ?.filter(
                (row) => row.id === work || row.title.toLowerCase().includes(query.trim().toLowerCase()),
              )
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title} · {new Date(row.updatedAt).toLocaleDateString()}
                </option>
              ))}
          </select>
        </label>
        {list && !list.length && <p>尚未找到工作簿。可先在科研办公导入 XLSX 或 CSV，再回到文稿编排。</p>}
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
        {error && !book && <Button onClick={() => again((n) => n + 1)}>重新读取</Button>}
        {work && !book && !error && <small role="status">正在打开工作簿…</small>}
        {book && book.id === work && (
          <>
            <div className="lydf-fields">
              <label className="lyx-field">
                数据工作表
                <select
                  value={sheet}
                  onChange={(e) => {
                    const index = +e.target.value
                    clear()
                    tab(index)
                    range(usedArea(book.book, index))
                  }}
                >
                  {book.book.sheets.map((s, n) => (
                    <option value={n} key={n}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="lyx-field">
                数据区域
                <input
                  value={area}
                  autoCapitalize="characters"
                  placeholder="A1:C8"
                  onChange={(e) => {
                    clear()
                    range(e.target.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) read()
                  }}
                />
              </label>
            </div>
            <div className="lyx-line lydf-wrap">
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={firstHeader}
                  onChange={(e) => {
                    clear()
                    header(e.target.checked)
                  }}
                />
                首行为列名
              </label>
              <Button icon={BookOpenCheck} tone="soft" onClick={read}>
                读取范围
              </Button>
            </div>
            {!item && (
              <small>
                范围至少两列，每次不超过 5 万格、60 列和 1,500 行。可缩小范围以避免带入个人信息。
              </small>
            )}
          </>
        )}
        {item && plot && (
          <>
            {changes && (
              <div className={changes.changes.length ? 'lydf-warn' : 'lydf-tip'}>
                <p>{changes.summary}</p>
                {!!changes.changes.length && (
                  <details className="lyx-details" open>
                    <summary>查看变化 · 最多前 8 处</summary>
                    <small>按跳过空行和所选合计行后的顺序对照，增删行可能导致后续数值移位。</small>
                    {changes.changes.map((item, i) => (
                      <p key={i}>
                        {item.where}　{item.before ?? '无此行'} → {item.after ?? '无此行'}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            )}
            {!changes?.keep && (
              <small>有可用数值时优先预选一组图表，否则展示表格。请逐项检查下方预览，选择需要的列。</small>
            )}
            <PlotFields item={item} plot={plot} change={update} />
          </>
        )}
      </div>
    </Dialog>
  )
}
