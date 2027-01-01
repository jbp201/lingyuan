import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from 'lucide-react'
import type { Deck, Slide } from '../model'
import { Button, Dialog, Tabs } from '../shared'
import { ExampleHelp } from '../ExampleHelp'
import { DeckPreview } from './CreateDeck'
import { gridText, isData, parseData, readGrid, type Grid, type DataLayout } from './data'
import { splitSlide } from './arrange'
import { layouts } from './outline'

interface Props {
  slide?: Slide
  deck: Deck
  close: () => void
  save: (pages: Slide[]) => void
}
const sample: Grid = {
  header: ['季度', '计划', '实际'],
  rows: [
    ['第一季度', '32', '30'],
    ['第二季度', '38', '40'],
    ['第三季度', '45', '47'],
    ['第四季度', '48', '51'],
  ],
}
const empty: Grid = {
  header: ['类别', '数值'],
  rows: [
    ['', ''],
    ['', ''],
  ],
}
function initial(slide?: Slide) {
  if (!slide) return empty
  try {
    return readGrid(slide.body, slide.layout !== 'table')
  } catch {
    return null
  }
}

export function DataEditor({ slide, deck, close, save }: Props) {
  const [kind, choose] = useState<DataLayout>(slide && isData(slide.layout) ? slide.layout : 'columns')
  const [title, rename] = useState(slide?.title || '')
  const [source, caption] = useState(slide?.source || '')
  const [original] = useState(() => initial(slide))
  const [grid, set] = useState<Grid>(original || empty)
  const [mode, toggle] = useState<'edit' | 'paste'>(
    original && original.rows.length < 60 ? 'edit' : 'paste',
  )
  const [raw, type] = useState(slide?.body || '')
  const [error, fail] = useState('')
  const [beforeExample, remember] = useState<{
    grid: Grid
    mode: 'edit' | 'paste'
    raw: string
    title: string
    source: string
    kind: DataLayout
  }>()
  const entered = mode === 'paste' ? !!raw.trim() : grid.rows.some((row) => row.some((cell) => cell.trim()))
  function fillExample() {
    remember({ grid, mode, raw, title, source, kind })
    set(sample)
    toggle('edit')
    fail('')
    rename('季度计划与实际')
    caption('示例数据 · 请替换')
  }
  function restoreInput() {
    if (!beforeExample) return
    set(beforeExample.grid)
    type(beforeExample.raw)
    toggle(beforeExample.mode)
    rename(beforeExample.title)
    caption(beforeExample.source)
    choose(beforeExample.kind)
    fail('')
    remember(undefined)
  }
  const body = mode === 'edit' ? gridText(grid) : raw
  const result = useMemo(() => parseData(body, kind), [body, kind])
  const pages = useMemo(() => {
    if (!result.grid) return []
    return splitSlide(
      { ...slide, title, source, layout: kind, body, notes: slide?.notes || '', build: undefined },
      false,
    )
  }, [result, kind, title, body, source, slide])
  function change(next: 'edit' | 'paste') {
    if (next === mode) return
    fail('')
    if (next === 'edit') {
      try {
        const updated = readGrid(raw, kind !== 'table')
        if (updated.rows.length > 60 || updated.header.length > 12) {
          fail('表格较大，请使用粘贴编辑，保存时会自动分页。')
          return
        }
        set(updated)
      } catch (e) {
        fail(e instanceof Error ? e.message : '请检查数据。')
        return
      }
    } else type(body)
    toggle(next)
  }
  function cell(y: number, x: number, value: string) {
    const replace = (row: string[]) => row.map((v, i) => (i === x ? value : v))
    set(
      y === 0
        ? { ...grid, header: replace(grid.header) }
        : { ...grid, rows: grid.rows.map((row, i) => (i + 1 === y ? replace(row) : row)) },
    )
  }
  function move(index: number, direction: number) {
    const rows = grid.rows.slice()
    rows.splice(index + direction, 0, rows.splice(index, 1)[0])
    set({ ...grid, rows })
  }
  const removeColumn = (x: number) =>
    set({
      header: grid.header.filter((_, i) => i !== x),
      rows: grid.rows.map((row) => row.filter((_, i) => i !== x)),
    })
  const addColumn = () =>
    set({
      header: [...grid.header, '指标 ' + grid.header.length],
      rows: grid.rows.map((row) => [...row, '']),
    })
  const preview = pages.length > 0 && pages.length + deck.slides.length - (slide ? 1 : 0) <= 300
  const delivery = pages[0]?.layout === 'table' ? 'PPTX 表格可编辑' : 'PPTX 图表可编辑'
  return (
    <Dialog
      title={slide ? '编辑图表与表格' : '新增数据页'}
      wide
      onClose={close}
      footer={
        <>
          <span className="lyx-muted lyx-flex">
            {pages.length > 1 ? '自动拆成 ' + pages.length + ' 页' : preview ? delivery : '请核对数据'}
          </span>
          <Button onClick={close}>取消</Button>
          <Button
            tone="primary"
            icon={Check}
            disabled={!title.trim() || !preview}
            onClick={() => save(pages)}
          >
            {slide ? '应用数据' : '添加到演示'}
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <Tabs<DataLayout>
          label="数据展示形式"
          value={kind}
          onChange={choose}
          options={(['columns', 'bars', 'line', 'table'] as const).map((k) => [k, layouts[k]])}
        />
        <div className="lyx-fields">
          <label className="lyx-field">
            页面标题
            <input value={title} onChange={(e) => rename(e.target.value)} placeholder="输入标题" />
          </label>
          <label className="lyx-field">
            来源与单位
            <input
              value={source}
              onChange={(e) => caption(e.target.value)}
              placeholder="工作表名称、单位等"
            />
          </label>
        </div>
        <div className="lyx-wrap">
          <Tabs
            label="输入方式"
            value={mode}
            options={[
              ['edit', '逐格编辑'],
              ['paste', '粘贴数据'],
            ]}
            onChange={change}
          />
        </div>
        {beforeExample && (
          <div className="lyx-line">
            <small>当前为示例数据。添加时会写入演示。</small>
            <Button tone="outline" onClick={restoreInput}>
              恢复原输入
            </Button>
          </div>
        )}
        {mode === 'paste' ? (
          <label className="lyx-field">
            首行填列名，支持表格复制、CSV 和 Markdown 表格
            <textarea
              rows={7}
              value={raw}
              onChange={(e) => {
                type(e.target.value)
                fail('')
              }}
              placeholder="粘贴包含表头的数据"
            />
          </label>
        ) : (
          <>
            <div className="lyx-data-scroll">
              <table className="lyx-data-grid" data-pair={grid.header.length === 2 || undefined}>
                <tbody>
                  {[grid.header, ...grid.rows].map((row, y) => (
                    <tr key={y}>
                      <th>{y || '表头'}</th>
                      {row.map((value, x) => (
                        <td key={x}>
                          <div>
                            <input
                              aria-label={y ? '行 ' + y + ' 列 ' + (x + 1) : '列名 ' + (x + 1)}
                              value={value}
                              placeholder={
                                y === 0 ? '列名' : x === 0 ? '类别' : kind === 'table' ? '单元格' : '数值'
                              }
                              onPaste={(e) => {
                                const raw = e.clipboardData.getData('text')
                                if (!/[\t\n]/.test(raw)) return
                                e.preventDefault()
                                type(raw)
                                toggle('paste')
                              }}
                              onChange={(e) => cell(y, x, e.target.value)}
                            />
                            {!y && x > 0 && row.length > 2 && (
                              <Button
                                label={'移除第 ' + (x + 1) + ' 列'}
                                icon={Trash2}
                                onClick={() => removeColumn(x)}
                              />
                            )}
                          </div>
                        </td>
                      ))}
                      <td>
                        {y === 0 ? (
                          '顺序'
                        ) : (
                          <div>
                            <Button
                              label={'上移第 ' + y + ' 行'}
                              disabled={y === 1}
                              icon={ArrowUp}
                              onClick={() => move(y - 1, -1)}
                            />
                            <Button
                              label={'下移第 ' + y + ' 行'}
                              disabled={y === grid.rows.length}
                              icon={ArrowDown}
                              onClick={() => move(y - 1, 1)}
                            />
                            <Button
                              label={'移除第 ' + y + ' 行'}
                              disabled={grid.rows.length === 1}
                              icon={Trash2}
                              onClick={() =>
                                set({ ...grid, rows: grid.rows.filter((_, i) => i !== y - 1) })
                              }
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lyx-wrap">
              <Button
                icon={Plus}
                tone="outline"
                disabled={grid.rows.length >= 60}
                onClick={() => set({ ...grid, rows: [...grid.rows, grid.header.map(() => '')] })}
              >
                添加行
              </Button>
              <Button
                icon={Plus}
                tone="outline"
                disabled={grid.header.length >= (kind === 'table' ? 12 : 5)}
                onClick={addColumn}
              >
                添加列
              </Button>
            </div>
          </>
        )}
        {(error || ((entered || slide) && result.error)) && (
          <p className="lyx-error" role="alert">
            {error || result.error}
          </p>
        )}
        {pages.length > 0 && !preview && <p className="lyx-error">添加后超过 300 页，请缩小数据范围。</p>}
        {preview && <DeckPreview deck={{ ...deck, active: 0, slides: pages }} />}
        <ExampleHelp title={slide || beforeExample ? '数据格式' : '帮助与示例'}>
          <p>
            {kind === 'table'
              ? '首行作为表头。表格过宽时按列拆分，每页保留第一列。'
              : '首列为类别，其余每列为一个数值系列。百分比可写成 35%，请统一计量单位。'}
          </p>
          {!slide && !beforeExample && (
            <Button tone="outline" onClick={fillExample}>
              填入示例
            </Button>
          )}
        </ExampleHelp>
      </div>
    </Dialog>
  )
}
