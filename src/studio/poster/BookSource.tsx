import { useEffect, useState } from 'react'
import { BookOpenCheck, Plus } from 'lucide-react'
import { listStudioItems } from '../library'
import { Button, Dialog, useStudio } from '../shared'
import { errorText } from '../model'
import type { StudioSummary } from '../contract'
import { usedArea } from '../slides/from-work'
import { type Book, loadBook, makeSheet, defaultPlot } from '../slides/defense/sources'
import type { SheetItem, Plot } from '../slides/defense/model'
import { PlotFields, gridResult } from '../slides/defense/PlotFields'
import { fromSheet } from './collect'
import type { Block } from './model'

export function BookSource({ close, take }: { close: () => void; take: (blocks: Block[]) => void }) {
  const { scope } = useStudio()
  const [entries, list] = useState<StudioSummary[]>()
  const [work, choose] = useState('')
  const [book, load] = useState<Book>()
  const [sheet, tab] = useState(0)
  const [area, range] = useState('')
  const [firstHeader, header] = useState(true)
  const [item, set] = useState<SheetItem>()
  const [plot, update] = useState<Plot>()
  const [error, fail] = useState('')
  function reset() {
    set(undefined)
    update(undefined)
    fail('')
  }
  useEffect(() => {
    let live = true
    void listStudioItems(scope)
      .then((values) => {
        if (live) list(values.filter((e) => e.kind === 'sheet'))
      })
      .catch((e) => {
        if (live) fail(errorText(e))
      })
    return () => {
      live = false
    }
  }, [scope])
  useEffect(() => {
    reset()
    load(undefined)
    if (!work) return
    const controller = new AbortController()
    const { signal } = controller
    void loadBook(scope, work, signal)
      .then((value) => {
        if (signal.aborted) return
        tab(value.book.active)
        range(usedArea(value.book, value.book.active))
        load(value)
      })
      .catch((e) => {
        if (!signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [scope, work])
  function read() {
    reset()
    if (!book || book.id !== work) return
    try {
      const result = makeSheet(book, { work, sheet, area, firstHeader })
      range(result.spec.area)
      set(result)
      update(defaultPlot(result))
    } catch (e) {
      fail(errorText(e))
    }
  }
  const result = gridResult(item?.grid, plot)
  return (
    <Dialog
      title="从工作簿选数据"
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            tone="primary"
            icon={Plus}
            disabled={!item || !plot || !result.value}
            onClick={() => {
              if (!item || !plot || !result.value) return
              try {
                take([fromSheet(item, plot)])
              } catch (e) {
                fail(errorText(e))
              }
            }}
          >
            加入海报
          </Button>
        </>
      }
    >
      <div className="lydf-stack">
        <p className="lydf-tip">
          仅复制展示列的当前计算结果，后续编辑相互独立。每图最多 16 个类别，表格最多 8 列、18 行数据。
        </p>
        <label className="lyx-field">
          科研办公工作簿
          <select
            value={work}
            onChange={(e) => {
              reset()
              choose(e.target.value)
            }}
          >
            <option value="">请选择工作簿</option>
            {entries?.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title} · {new Date(entry.updatedAt).toLocaleDateString()}
              </option>
            ))}
          </select>
        </label>
        {entries && !entries.length && <p>还没有工作簿。也可返回海报，使用「图表」直接粘贴数据。</p>}
        {work && !book && !error && <small role="status">读取工作簿…</small>}
        {book && book.id === work && (
          <>
            <div className="lydf-fields">
              <label className="lyx-field">
                数据工作表
                <select
                  value={sheet}
                  onChange={(e) => {
                    reset()
                    const index = +e.target.value
                    tab(index)
                    range(usedArea(book.book, index))
                  }}
                >
                  {book.book.sheets.map((s, i) => (
                    <option key={i} value={i}>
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
                    reset()
                    range(e.target.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) read()
                  }}
                />
              </label>
            </div>
            <div className="lyx-wrap">
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={firstHeader}
                  onChange={(e) => {
                    reset()
                    header(e.target.checked)
                  }}
                />
                首行为列名
              </label>
              <Button tone="soft" icon={BookOpenCheck} onClick={read}>
                读取范围
              </Button>
            </div>
          </>
        )}
        {item && plot && (
          <PlotFields
            item={item}
            plot={plot}
            change={(p) => {
              fail('')
              update(p)
            }}
          />
        )}
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
