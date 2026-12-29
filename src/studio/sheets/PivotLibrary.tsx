import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronRight, FileSpreadsheet, Search, TableProperties } from 'lucide-react'
import type { StudioSummary } from '../contract'
import { listStudioItems, loadWork } from '../library'
import { errorText } from '../model'
import { Button, Dialog, Empty, useStudio } from '../shared'
import { caption, metricTitle, periodLabels, rebindRecipe, recipeFields, type Header } from './pivot-fields'
import { validRecipe, type PivotRecipe } from './pivot-model'
import { layoutOnly } from './pivot-workbook'

type Preset = { name: string; recipe: PivotRecipe }
type Props = {
  workId: string
  headers: Header[]
  current: PivotRecipe
  close: () => void
  use: (recipe: PivotRecipe) => void
}

/** Only the selected, saved workbook is opened. Keep a field layout in this
 * dialog, never a second workbook or any of its filter values. */
export function PivotLibrary({ workId, headers, current, close, use }: Props) {
  const { scope } = useStudio()
  const [items, store] = useState<StudioSummary[]>()
  const [query, search] = useState('')
  const [limit, more] = useState(60)
  const [target, select] = useState<StudioSummary>()
  const [presets, set] = useState<Preset[]>()
  const [error, warn] = useState('')
  useEffect(() => {
    let live = true
    void listStudioItems(scope).then(
      (data) => {
        if (live) store(data.filter((work) => work.kind === 'sheet' && work.id !== workId))
      },
      (reason) => {
        if (live) warn(errorText(reason))
      },
    )
    return () => {
      live = false
    }
  }, [scope, workId])
  useEffect(() => {
    if (!target) return
    let live = true
    const load = async () => {
      try {
        const { content } = await loadWork(target.id, scope)
        if (!live) return
        if (content.kind !== 'sheet') throw new Error('未找到这份工作簿。')
        const rows: Preset[] = []
        for (const sheet of content.sheets) {
          if (!sheet.pivot || !validRecipe(sheet.pivot.recipe)) continue
          const clean = layoutOnly(sheet.pivot.recipe, current)
          rows.push({ name: sheet.name, recipe: rebindRecipe(clean, current.range, headers, true) })
        }
        set(rows)
      } catch (reason) {
        if (live) warn(errorText(reason))
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [target, scope, headers, current])
  const matches = useMemo(
    () => items?.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase())),
    [items, query],
  )
  function open(value?: StudioSummary) {
    warn('')
    select(value)
    set(undefined)
  }
  return (
    <Dialog
      title="从其他工作簿复用"
      onClose={close}
      footer={
        <>
          {target && (
            <Button icon={ArrowLeft} onClick={() => open()}>
              返回工作簿
            </Button>
          )}
          <Button onClick={close}>取消</Button>
        </>
      }
    >
      <div className="lyx-pv-library">
        <p>
          只复用字段布局、统计方式和显示设置。使用当前明细范围，不复制旧数据、来源关联或筛选值。应用后请重新核对筛选。
        </p>
        {!target ? (
          <label className="lyx-pv-search">
            <Search size={15} />
            <input
              aria-label="搜索本机工作簿"
              value={query}
              placeholder="工作簿名称"
              maxLength={160}
              onChange={(event) => {
                search(event.currentTarget.value)
                more(60)
              }}
            />
          </label>
        ) : (
          <strong>{target.title}</strong>
        )}
        {error ? (
          <p role="alert" className="lyx-error">
            {error}
          </p>
        ) : !target ? (
          !matches ? (
            <small>正在读取本机工作簿列表…</small>
          ) : matches.length ? (
            <div className="lyx-pv-library-items">
              {matches.slice(0, limit).map((work) => (
                <button type="button" key={work.id} onClick={() => open(work)}>
                  <FileSpreadsheet size={17} />
                  <span>
                    {work.title}
                    <small>
                      {new Date(work.updatedAt).toLocaleString()} · {work.preview}
                    </small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
              {matches.length > limit && <Button onClick={() => more(limit + 60)}>显示更多工作簿</Button>}
            </div>
          ) : (
            <Empty title="没有匹配的其他工作簿" icon={FileSpreadsheet}>
              <p>可先从「单位月报」模板创建一份作品，再来复用它的设置。</p>
            </Empty>
          )
        ) : !presets ? (
          <small>正在读取已保存的设置…</small>
        ) : !presets.length ? (
          <Empty icon={TableProperties} title="此工作簿没有可复用的报表设置">
            <p>请选择在灵元生成过透视报表的工作簿。</p>
          </Empty>
        ) : (
          <div className="lyx-pv-library-items">
            {presets.map(({ name, recipe }) => {
              const unmatched = new Set(
                recipeFields(recipe)
                  .filter((field) => field.column < 0)
                  .map(caption),
              )
              return (
                <button type="button" key={name} onClick={() => use(recipe)}>
                  <TableProperties size={17} />
                  <span>
                    {name}
                    <small>
                      {recipe.rows.map(caption).join(' / ')}
                      {recipe.columns
                        ? ' × ' +
                          caption(recipe.columns.field) +
                          ' · ' +
                          periodLabels[recipe.columns.period]
                        : ''}
                    </small>
                    <small>{recipe.metrics.map(metricTitle).join('、')}</small>
                    <small className={unmatched.size ? 'lyx-error' : ''}>
                      {unmatched.size ? '需手动匹配 ' + unmatched.size + ' 个字段' : '字段已按当前表头匹配'}
                    </small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Dialog>
  )
}
