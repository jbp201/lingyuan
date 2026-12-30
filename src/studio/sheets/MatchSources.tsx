import { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, FileSpreadsheet, Search, Upload, X } from 'lucide-react'
import { listStudioItems, loadWork } from '../library'
import type { StudioSummary } from '../contract'
import { checkZip, fileContent, fileLimit, readLocalFile } from '../ingest'
import { errorText, type Workbook } from '../model'
import { Button, Dialog, useStudio } from '../shared'
import { ExampleHelp } from '../ExampleHelp'
import { available, defaultRange, sideName, sides, sourceFor, type Side } from './match-model'
import { rangeName, type Range } from './ranges'
import { widthOf } from './delimited'
import { MatchArea } from './MatchArea'
import { sourceIndex } from './pivot-workbook'
import { summaryRow } from './analysis'

export type Other = {
  title: string
  book: Workbook
  library?: { id: string; revision: number; updatedAt: number; createdAt: number }
  widths?: Map<number, Record<string, number>>
}
export type Settings = { other?: Other; left: number; right: number; areas: Record<Side, string> }
function detailIndex(book: Workbook) {
  const active = book.sheets[book.active]
  return active?.pivot ? sourceIndex(book, active.pivot) : active ? book.active : -1
}
export const initialSources = (book: Workbook): Settings => {
  const left = detailIndex(book)
  const right = available(book, left)[0] ?? -1
  return {
    left,
    right,
    areas: {
      left: rangeName(defaultRange(book, left)),
      right: right < 0 ? '' : rangeName(defaultRange(book, right)),
    },
  }
}
export async function loadOther(id: string, scope: string): Promise<Other> {
  const work = await loadWork(id, scope)
  if (work.content.kind !== 'sheet' || !available(work.content).length)
    throw new Error('这份作品没有可用的明细表。')
  return {
    title: work.title,
    book: work.content,
    library: { id, revision: work.revision, updatedAt: work.updatedAt, createdAt: work.createdAt },
  }
}

function Library({ id, choose, close }: { id: string; choose: (item: Other) => void; close: () => void }) {
  const { scope } = useStudio()
  const [items, store] = useState<StudioSummary[]>()
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  useEffect(() => {
    let current = true
    void listStudioItems(scope).then(
      (rows) => {
        if (current) store(rows.filter((item) => item.kind === 'sheet' && item.id !== id))
      },
      (reason) => {
        if (current) warn(errorText(reason))
      },
    )
    return () => {
      current = false
    }
  }, [scope, id])
  const matches = items?.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
  async function select(item: StudioSummary) {
    wait(true)
    warn('')
    try {
      choose(await loadOther(item.id, scope))
    } catch (reason) {
      warn(errorText(reason))
    } finally {
      wait(false)
    }
  }
  return (
    <Dialog
      title="选择本机工作簿"
      onClose={() => {
        if (!busy) close()
      }}
      footer={
        <Button disabled={busy} onClick={close}>
          返回
        </Button>
      }
    >
      <div className="lym-dialog">
        <p>仅读取选中作品已保存的内容。请先保存其他窗口中的更改。</p>
        <label className="lym-search">
          <Search size={16} />
          <input
            value={query}
            aria-label="查找本机工作簿"
            placeholder="按作品名称查找"
            onChange={(e) => {
              search(e.target.value)
              more(40)
            }}
          />
        </label>
        {problem && (
          <p className="lyx-error" role="alert">
            {problem}
          </p>
        )}
        {!matches ? (
          !problem && <small>正在查找…</small>
        ) : matches.length ? (
          <>
            {matches.slice(0, limit).map((item) => (
              <button
                type="button"
                className="lym-library"
                key={item.id}
                disabled={busy}
                onClick={() => void select(item)}
              >
                <FileSpreadsheet size={18} />
                <span>
                  <b>{item.title}</b>
                  <small>{new Date(item.updatedAt).toLocaleString()}</small>
                </span>
              </button>
            ))}
            {matches.length > limit && <Button onClick={() => more(limit + 40)}>显示更多</Button>}
          </>
        ) : (
          <p>没有找到其他工作簿，也可以返回后临时选取一份 Excel 或 CSV。</p>
        )}
      </div>
    </Dialog>
  )
}

export function MatchSources({
  book,
  title,
  id,
  settings,
  reading,
  change,
  selection,
  practice,
  intro,
  example,
}: {
  book: Workbook
  title: string
  id: string
  settings: Settings
  reading: (value: boolean) => void
  change: (s: Settings) => void
  selection?: Range
  practice: boolean
  intro?: string
  example: () => void
}) {
  const { scope } = useStudio()
  const [library, show] = useState(false)
  const [preview, inspect] = useState<Side>()
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  const [reloadNote, hint] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const { other } = settings
  function choose(next?: Other) {
    if (!active.current) return
    const target = next?.book ?? book
    let index = next ? detailIndex(target) : (available(target, settings.left)[0] ?? -1)
    let custom = ''
    let note = ''
    if (next?.library && other?.library?.id === next.library.id) {
      // Sheet order and the active tab may have changed elsewhere. A
      // missing sheet needs explicit selection, never an index fallback.
      const old = other.book.sheets[settings.right]
      index = old
        ? target.sheets.findIndex(
            (s) => !s.pivot && (old.sheetId ? s.sheetId === old.sheetId : s.name === old.name),
          )
        : -1
      if (index < 0) note = '原对照工作表已移除或改名，请重新选表。'
      else if (settings.areas.right !== rangeName(defaultRange(other.book, settings.right))) {
        custom = settings.areas.right
        note = '已重载原工作表并保留自定区域，请核对末行。'
      } else note = '已重载原工作表，并按新内容调整自动范围。'
    }
    change({
      ...settings,
      other: next,
      right: index,
      areas: {
        ...settings.areas,
        right: index < 0 ? '' : custom || rangeName(defaultRange(target, index)),
      },
    })
    warn('')
    hint(note)
    show(false)
  }
  async function load(work: () => Promise<Other>) {
    wait(true)
    reading(true)
    warn('')
    hint('')
    try {
      choose(await work())
    } catch (reason) {
      if (active.current) warn(errorText(reason) + ' 未更换此前的对照选择。')
    } finally {
      if (active.current) {
        wait(false)
        reading(false)
      }
    }
  }
  function local(file: File) {
    void load(async () => {
      if (!/\.(xlsx|csv|tsv)$/i.test(file.name)) throw new Error('请选择 XLSX、CSV 或 TSV 文件。')
      const input = await readLocalFile(file)
      if (input.bytes.length > fileLimit) throw new Error('单个文件不能超过 50 MB。')
      if (/\.xlsx$/i.test(input.name)) {
        checkZip(input.bytes)
        const widths = new Map<number, Record<string, number>>()
        const { readWorkbook } = await import('./excel')
        const book = await readWorkbook(input.bytes, widths)
        return { title: file.name, book, widths }
      }
      const result = await fileContent(input)
      if (result.kind !== 'sheet' || !available(result).length) throw new Error('没有读到可用的明细表。')
      return { title: file.name, book: result }
    })
  }
  function setArea(side: Side, value: string) {
    hint('')
    change({ ...settings, areas: { ...settings.areas, [side]: value } })
  }
  return (
    <>
      <div className="lym-heading">
        <div>
          <h4>选择两份明细</h4>
          <small>区域首行为表头。选定的主表范围将作为回填副本。</small>
        </div>
      </div>
      {!practice && (
        <div className="lym-load">
          <span>对照来源</span>
          <Button aria-pressed={!other} disabled={busy} onClick={() => choose()}>
            当前工作簿
          </Button>
          <Button
            icon={FileSpreadsheet}
            aria-pressed={!!other?.library}
            disabled={busy}
            onClick={() => show(true)}
          >
            本机作品
          </Button>
          <Button
            icon={Upload}
            aria-pressed={!!other && !other.library}
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            临时文件
          </Button>
          {!other && settings.left >= 0 && settings.right >= 0 && (
            <Button
              disabled={busy}
              onClick={() =>
                change({
                  left: settings.right,
                  right: settings.left,
                  areas: { left: settings.areas.right, right: settings.areas.left },
                })
              }
            >
              交换两表
            </Button>
          )}
          <input
            type="file"
            aria-label="临时导入对照表"
            hidden
            ref={file}
            accept=".xlsx,.csv,.tsv"
            onChange={(e) => {
              const item = e.target.files?.[0]
              e.target.value = ''
              if (item) local(item)
            }}
          />
        </div>
      )}
      {book.sheets[book.active]?.pivot && (
        <p className="lym-note">
          {detailIndex(book) < 0
            ? '当前报表已失去来源，请另选一张普通明细表。'
            : '当前打开的是透视报表。默认核对其来源明细，请确认范围。'}
        </p>
      )}
      {busy && <p role="status">正在读取对照表…</p>}
      {reloadNote && (
        <p className="lym-tip" role="status">
          {reloadNote}
        </p>
      )}
      {problem && (
        <p role="alert" className="lyx-error">
          {problem}
        </p>
      )}
      <div className="lym-sources">
        {sides.map((side) => {
          const external = side === 'right' ? other : undefined
          const data = external?.book ?? book,
            index = settings[side],
            sheet = data.sheets[index]
          const name = sideName[side]
          const widths = external?.widths?.get(index)
          const valid = sourceFor(data, index, settings.areas[side], widths)
          const empty = sheet && !widthOf(sheet.rows)
          return (
            <section className="lym-source" key={side}>
              <div className="lym-heading">
                <strong>{name}</strong>
                <small>{side === 'left' ? '生成副本' : '只读对照'}</small>
              </div>
              <div className="lym-book">
                <FileSpreadsheet size={16} />
                <span>{external?.title ?? title}</span>
                {external && (
                  <Button icon={X} label="移除外部对照" disabled={busy} onClick={() => choose()} />
                )}
              </div>
              <label>
                工作表
                <select
                  aria-label={name + '工作表'}
                  value={index}
                  onChange={(e) => {
                    const value = Number(e.target.value)
                    hint('')
                    change({
                      ...settings,
                      [side]: value,
                      areas: { ...settings.areas, [side]: rangeName(defaultRange(data, value)) },
                    })
                  }}
                >
                  {index < 0 && <option value={-1}>选择明细表</option>}
                  {data.sheets.map((s, i) => (
                    <option value={i} disabled={!!s.pivot} key={i}>
                      {s.name}
                      {s.pivot ? ' · 透视报表' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {empty ? (
                <p className="lyx-muted">当前表为空。请选择其他工作表，或先在原表中填写列名和明细。</p>
              ) : sheet ? (
                <>
                  <label>
                    核对区域
                    <input
                      value={settings.areas[side]}
                      aria-label={name + '核对区域'}
                      aria-invalid={!valid}
                      placeholder="A1:G200"
                      maxLength={40}
                      spellCheck={false}
                      onChange={(e) => setArea(side, e.target.value)}
                    />
                  </label>
                  <div className="lym-row">
                    <Button onClick={() => setArea(side, rangeName(defaultRange(data, index)))}>
                      自动范围
                    </Button>
                    <Button
                      label={'预览' + name + '原行'}
                      disabled={!sheet.rows.length || !widthOf(sheet.rows)}
                      onClick={() => inspect(side)}
                    >
                      预览原行
                    </Button>
                    {!practice &&
                      !external &&
                      selection &&
                      index === book.active &&
                      selection.bottom > selection.top && (
                        <Button onClick={() => setArea(side, rangeName(selection))}>使用选区</Button>
                      )}
                    {external?.library && (
                      <Button
                        disabled={busy}
                        onClick={() => void load(() => loadOther(external.library!.id, scope))}
                      >
                        重载作品
                      </Button>
                    )}
                  </div>
                  {widths && <small>临时 Excel 检测到纯补零格式，非负整数编号按显示宽度保留。</small>}
                  {preview === side && (
                    <MatchArea
                      source={valid ?? { book: data, index, range: defaultRange(data, index), widths }}
                      side={side}
                      close={() => inspect(undefined)}
                      choose={(range) => {
                        setArea(side, rangeName(range))
                        inspect(undefined)
                      }}
                    />
                  )}
                  {valid ? (
                    <div className="lym-info">
                      <span>
                        <Check size={14} />第 {valid.range.top + 1} 行表头 ·{' '}
                        {valid.range.bottom - valid.range.top} 行明细
                      </span>
                      <small>
                        {sheet.rows[valid.range.top]
                          ?.slice(valid.range.left, valid.range.right + 1)
                          .map((s) => s.trim() || '无标题')
                          .join(' · ')
                          .slice(0, 170)}
                      </small>
                      {valid.range.top === valid.range.bottom ? (
                        <small className="lym-tip">当前只选中了表头，将按空名单核对。</small>
                      ) : (
                        summaryRow(
                          sheet.rows[valid.range.bottom]?.slice(valid.range.left, valid.range.right + 1) ??
                            [],
                        ) && (
                          <div className="lym-row lym-tip">
                            末行可能是汇总行
                            <Button
                              label={'排除' + name + '末行'}
                              onClick={() =>
                                setArea(side, rangeName({ ...valid.range, bottom: valid.range.bottom - 1 }))
                              }
                            >
                              排除末行
                            </Button>
                          </div>
                        )
                      )}
                    </div>
                  ) : (
                    <small className="lyx-error">
                      现有 {sheet.rows.length} 行、{widthOf(sheet.rows)}{' '}
                      列。请在已有区域内选择包含表头的范围。
                    </small>
                  )}
                </>
              ) : (
                <p>
                  {side === 'left'
                    ? '请从工作表列表中选择主表明细。'
                    : '可在列表选明细、从本机作品选表，或临时导入文件。同表时请选择不重叠的区域。'}
                </p>
              )}
            </section>
          )
        })}
      </div>
      {practice ? (
        <p className="lym-note">{intro}</p>
      ) : (
        <>
          <small>临时打开的文件不会加入作品库。</small>
          <ExampleHelp>
            <p>
              使用普通明细表。透视报表请先转为普通表，或选择它的来源表。临时文件支持 Excel、CSV 和 TSV。
            </p>
            <p>练习单独使用模拟数据，可随时返回当前表格。</p>
            <Button tone="outline" icon={BookOpen} onClick={example}>
              核对练习
            </Button>
          </ExampleHelp>
        </>
      )}
      {library && <Library id={id} choose={choose} close={() => show(false)} />}
    </>
  )
}
