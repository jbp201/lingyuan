import { useEffect, useMemo, useRef, useState } from 'react'
import { BookPlus, ChevronDown, FileUp, FolderOpen, Search } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import type { StudyImportProps } from '../types'
import {
  checkedTitle,
  compare,
  limits,
  message,
  selectOne,
  selectedRows,
  selection,
  type Entry,
  type Privacy,
} from './cards'
import { accepted, loadCards, type Loaded } from './read'
import { candidates, suggest } from './tables'
import { Columns, type Assignment, type Choice } from './Columns'
import {
  Disclosure,
  ExistingAnswers,
  useProfileExit,
  Pager,
  Preview,
  Range,
  Title,
  Toggle,
  pageSize,
  positions,
} from './parts'
import './io.css'

const blank: Privacy = { source: false, quote: false }
type Filter = 'all' | 'selected' | 'same' | 'different' | 'invalid'
function attempt<T>(read: () => T) {
  try {
    return { value: read(), problem: '' }
  } catch (error) {
    return { value: undefined, problem: message(error) }
  }
}
const empty: Entry[] = []
const isRepeat = (row: Entry) => row.existing || row.duplicateOf !== undefined
const fold = (value: string) => value.trim().normalize('NFKC').toLowerCase()

export default function Import({ existing, file, close, choose }: StudyImportProps) {
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = useRef<AbortController | null>(null)
  const submitting = useRef(false)
  const [pending, busy] = useState(false)
  const [working, wait] = useState(false)
  const [issue, fail] = useState('')
  const [name, label] = useState('')
  const [data, load] = useState<Loaded>()
  const [title, rename] = useState('')
  const [choice, pick] = useState<Choice>({ index: 0, delimiter: '' })
  const [custom, assign] = useState<Assignment>()
  const [manual, check] = useState<Set<number>>()
  const [privacy, include] = useState<Privacy>(blank)
  const [includeDuplicates, allow] = useState(false)
  const [range, changeRange] = useState<[string, string]>()
  const [filter, show] = useState<Filter>('all')
  const [term, search] = useState('')
  const [page, turn] = useState(0)
  const [dragging, hover] = useState(false)

  const table = useMemo(
    () =>
      attempt(() =>
        data?.kind === 'table' ? data.reader.load(choice.index, choice.delimiter) : undefined,
      ),
    [data, choice],
  )
  const mapping = useMemo(() => custom || (table.value && suggest(table.value)), [table.value, custom])
  const checked = useMemo(
    () =>
      attempt(() => {
        if (data?.kind === 'cards')
          return compare(
            data.cards.map((card, i) => ({ card, row: i + 1 })),
            existing,
          )
        if (table.value && mapping)
          return compare(candidates(table.value, mapping.map, mapping.header), existing)
        return empty
      }),
    [data, existing, table.value, mapping],
  )
  const entries = checked.value ?? empty
  const defaults = useMemo(() => selectedRows(entries), [entries])
  const auto = useMemo(() => (defaults.size > limits.import ? new Set<number>() : defaults), [defaults])
  const selected = manual ?? auto
  const [first, last] = range ?? ['1', String(Math.min(entries.length, limits.import))]
  const counts = useMemo(
    () => ({
      repeat: entries.filter(isRepeat).length,
      invalid: entries.filter((i) => !i.card).length,
      different: entries.filter((i) => i.different).length,
      source: entries.filter((i) => i.card?.source).length,
      quote: entries.filter((i) => i.card?.quote).length,
    }),
    [entries],
  )
  const filtered = useMemo(() => {
    const needle = fold(term)
    return entries.filter((entry) => {
      if (filter === 'selected' && !selected.has(entry.index)) return false
      if (filter === 'same' && !isRepeat(entry)) return false
      if (filter === 'different' && !entry.different) return false
      if (filter === 'invalid' && entry.card) return false
      if (!needle) return true
      const row = entry.card
      return row
        ? [
            row.front,
            row.back,
            row.hint,
            ...row.tags,
            privacy.quote ? row.quote : '',
            privacy.source ? row.source : '',
          ].some((value) => !!value && fold(value).includes(needle))
        : fold(entry.error || '').includes(needle)
    })
  }, [entries, filter, selected, term, privacy])

  const shown = Math.max(0, Math.min(page, Math.ceil(filtered.length / pageSize) - 1))
  const error = issue || table.problem || checked.problem
  function reset() {
    turn(0)
    show('all')
    search('')
    include(blank)
    check(undefined)
    allow(false)
    changeRange(undefined)
    fail('')
  }
  function nextTable(value: Choice) {
    reset()
    assign(undefined)
    pick(value)
  }
  async function open(input: File) {
    if (submitting.current) return
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    busy(true)
    load(undefined)
    label(input.name)
    rename('')
    reset()
    try {
      const parsed = await loadCards(input, controller.signal)
      controller.signal.throwIfAborted()
      nextTable({ index: 0, delimiter: parsed.kind === 'table' ? parsed.delimiter : '' })
      rename(parsed.title)
      load(parsed)
    } catch (error) {
      if (!controller.signal.aborted) fail(message(error))
    } finally {
      if (current.current === controller) {
        current.current = null
        busy(false)
      }
    }
  }
  useEffect(() => {
    if (file) void open(file)
    return () => current.current?.abort()
  }, [file])
  useProfileExit(closeWhenReady)
  function closeWhenReady() {
    if (submitting.current) return
    current.current?.abort()
    close()
  }
  const flip = (item: Entry) => {
    fail('')
    try {
      check(selectOne(entries, selected, item))
    } catch (error) {
      fail(message(error))
    }
  }
  function pickRange(a = first, b = last) {
    fail('')
    try {
      const [from, to] = positions(entries.length, a, b)
      const items = selectedRows(entries.slice(from, to), includeDuplicates)
      if (items.size > limits.import)
        throw new Error('此范围有 ' + items.size + ' 张可选卡片。请缩小范围，每次最多 800 张。')
      if (!items.size) throw new Error('此范围没有可选卡片。请核对重复项或修改范围。')
      changeRange([a, b])
      check(items)
      search('')
      show('selected')
      paginate(0)
    } catch (error) {
      fail(message(error) + ' 原有选择未改变。')
    }
  }
  async function submit() {
    if (submitting.current || !data || pending) return
    fail('')
    try {
      const nextTitle = checkedTitle(title)
      const cards = selection(entries, selected, privacy)
      submitting.current = true
      wait(true)
      await choose(nextTitle, cards)
      close()
    } catch (error) {
      fail(message(error))
    } finally {
      submitting.current = false
      wait(false)
    }
  }
  function resetChoice() {
    search('')
    turn(0)
    show('all')
    fail('')
  }
  function paginate(i: number) {
    turn(i)
    list.current?.scrollTo({ top: 0 })
    list.current?.scrollIntoView({ block: 'start' })
  }
  function selectedOnly() {
    search('')
    show(selected.size ? 'selected' : 'all')
    paginate(0)
  }
  return (
    <Modal
      title="导入学习卡片"
      extra={'lycard-dialog lycard-import' + (entries.length ? ' has-cards' : '')}
      wide
      close={closeWhenReady}
      hint="将新建卡组。当前卡组仅用于查重，不会修改。"
      foot={
        <>
          {error && (
            <div className="lycard-status" data-error="true" role="alert">
              {error}
            </div>
          )}
          {pending ? (
            <span className="lycard-start" role="status">
              正在读取文件
            </span>
          ) : (
            entries.length > 0 && (
              <button
                className="text-btn lycard-start lycard-count"
                type="button"
                aria-label="查看已选卡片"
                aria-description={'已选 ' + selected.size + ' 张'}
                onClick={selectedOnly}
                disabled={working}
              >
                <span role="status">
                  已选 {selected.size} / {Math.min(entries.length, limits.import)} 张
                </span>
              </button>
            )
          )}
          <button type="button" className="btn" onClick={closeWhenReady} disabled={working}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void submit()}
            disabled={!data || !selected.size || pending || working || !!table.problem || !!checked.problem}
          >
            {working ? <Spinner /> : <BookPlus size={16} />}
            {working ? '正在导入' : '新建卡组并导入'}
          </button>
        </>
      }
    >
      <div
        className="lycard-stack lycard-work"
        aria-busy={working || pending}
        inert={working}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            e.stopPropagation()
            hover(true)
          }
        }}
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) hover(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          hover(false)
          const files = e.dataTransfer.files
          if (files.length === 1) void open(files[0])
          else if (files.length > 1) {
            current.current?.abort()
            load(undefined)
            label('')
            reset()
            fail('一次请选择一个卡片文件。')
          }
        }}
      >
        <input
          type="file"
          hidden
          ref={picker}
          aria-label="选取卡片文件"
          accept={accepted}
          onChange={(e) => {
            const selected = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (selected) void open(selected)
          }}
        />
        <div className="lycard-stack lycard-settings">
          {' '}
          <button
            type="button"
            className="lycard-file"
            data-empty={!name}
            data-over={dragging}
            onClick={() => picker.current?.click()}
          >
            {pending ? <Spinner /> : name ? <FolderOpen size={21} /> : <FileUp size={28} />}
            <span>
              <b>{name || '选择卡片文件'}</b>
              <small>
                {data?.kind === 'table' && data.reader.encoding ? data.reader.encoding + ' · ' : ''}
                {name ? '更换文件' : '灵元卡片 JSON、Excel、CSV 或 TSV'}
              </small>
            </span>
          </button>
          {!data && !pending && (
            <div className="lycard-help">
              <h3>表格可以这样准备</h3>
              <table>
                <thead>
                  <tr>
                    <th>正面</th>
                    <th>反面</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>水在标准大气压下的沸点是多少？</td>
                    <td>100 °C</td>
                  </tr>
                </tbody>
              </table>
              <small>
                一行一张，可在下一步调整列。Excel 仅读取可见工作表，公式只取已保存的值。支持 .lycards.json
                明文卡片文件。
              </small>
            </div>
          )}
          {data && (
            <>
              <Title
                value={title}
                set={(v) => {
                  rename(v)
                  fail('')
                }}
              />
              {data.kind === 'table' && (
                <Columns
                  reader={data.reader}
                  table={table.value}
                  assignment={mapping}
                  choice={choice}
                  change={nextTable}
                  assign={(value) => {
                    reset()
                    assign(value)
                  }}
                />
              )}
              {!!entries.length && (
                <>
                  <Disclosure
                    counts={counts}
                    value={privacy}
                    set={(key, on) => include({ ...privacy, [key]: on })}
                  />

                  <details
                    className="lycard-fold lycard-slice"
                    key={entries.length}
                    open={entries.length > limits.import}
                  >
                    <summary>
                      按序号选择
                      <span>
                        共 {entries.length} 条 <ChevronDown size={15} />
                      </span>
                    </summary>
                    <div className="lycard-section">
                      {entries.length > limits.import && (
                        <p className="lycard-warning">
                          每次最多导入 800 张。
                          {defaults.size > limits.import ? '请先分段选择。' : '已排除重复和无效项。'}
                        </p>
                      )}
                      {entries.length > limits.import && (
                        <label className="lycard-batches">
                          <select
                            aria-label="快速选取一批"
                            value=""
                            onChange={(e) => {
                              if (!e.currentTarget.value) return
                              const index = Number(e.currentTarget.value)
                              pickRange(
                                String(index),
                                String(Math.min(index + limits.import - 1, entries.length)),
                              )
                            }}
                          >
                            <option value="">快速选取一批</option>
                            {Array.from({ length: Math.ceil(entries.length / limits.import) }, (_, i) => {
                              const from = i * limits.import + 1
                              return (
                                <option key={from} value={from}>
                                  第 {from}–{Math.min(entries.length, from + limits.import - 1)} 张
                                </option>
                              )
                            })}
                          </select>
                        </label>
                      )}
                      <Range
                        total={entries.length}
                        start={first}
                        end={last}
                        change={(a, b) => {
                          changeRange([a, b])
                          fail('')
                        }}
                      />
                      {entries.some((row) => row.existing) && (
                        <Toggle value={includeDuplicates} onChange={allow}>
                          包括当前已有的卡片
                        </Toggle>
                      )}
                      <small>将按文件中的序号重新选择，不受搜索和筛选影响。</small>
                      <button type="button" className="btn sm" onClick={() => pickRange()}>
                        选取此范围
                      </button>
                    </div>
                  </details>
                </>
              )}
            </>
          )}
        </div>
        {data && entries.length > 0 && (
          <div ref={list} className="lycard-stack lycard-list">
            <div className="lycard-bar">
              <h3>
                导入预览 <small>共 {entries.length} 条</small>
              </h3>
              <div className="lycard-bar">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    resetChoice()
                    check(undefined)
                  }}
                >
                  默认选择
                </button>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    resetChoice()
                    check(new Set())
                  }}
                >
                  清空
                </button>
              </div>
            </div>
            {!!counts.repeat && (
              <small>
                {counts.repeat} 条重复默认不选。当前已有的卡片可手动选回。文件内重复的问答只选一条。
              </small>
            )}
            {!!counts.different && <small>同问异答已分别保留。</small>}
            {!!counts.invalid && (
              <small className="lycard-warning">
                {counts.invalid} 条无法导入。筛选「需修正」查看行号和原因。
              </small>
            )}
            <div className="lycard-filters">
              <div className="search-box">
                <Search size={16} />
                <input
                  type="search"
                  placeholder="搜索问答或标签"
                  aria-label="搜索待导入卡片"
                  value={term}
                  onChange={(e) => {
                    search(e.currentTarget.value)
                    turn(0)
                  }}
                />
              </div>
              <select
                aria-label="筛选待导入卡片"
                value={filter}
                onChange={(e) => {
                  show(e.currentTarget.value as Filter)
                  turn(0)
                }}
              >
                <option value="all">全部 {entries.length}</option>
                <option value="selected">已选 {selected.size}</option>
                <option value="same">重复 {counts.repeat}</option>
                <option value="different">同问异答 {counts.different}</option>
                <option value="invalid">需修正 {counts.invalid}</option>
              </select>
            </div>
            {(term || filter !== 'all') && (
              <small>仅显示 {filtered.length} 条。筛选不会取消其他卡片。</small>
            )}
            <Pager page={shown} total={filtered.length} set={paginate} />
            {!filtered.length && <p>没有符合条件的卡片。</p>}
            <div className="lycard-cards">
              {filtered.slice(shown * pageSize, (shown + 1) * pageSize).map((item) => (
                <article key={item.index} className="lycard-item" data-picked={selected.has(item.index)}>
                  <label className="lycard-select">
                    <input
                      type="checkbox"
                      aria-label={'选择第 ' + (item.index + 1) + ' 张'}
                      checked={selected.has(item.index)}
                      aria-describedby={'lycard-text-' + item.index}
                      disabled={!item.card}
                      onChange={() => flip(item)}
                    />
                    <b>第 {item.index + 1} 张</b>
                    {data.kind === 'table' && <small>表格第 {item.row} 行</small>}
                    {item.existing && <small className="lycard-badge">当前已有</small>}
                    {item.duplicateOf !== undefined && (
                      <small className="lycard-badge">与第 {item.duplicateOf + 1} 张相同</small>
                    )}
                    {item.different && <small className="lycard-badge">同问异答</small>}
                  </label>
                  <div id={'lycard-text-' + item.index}>
                    {item.card ? (
                      <Preview card={item.card} include={{ ...privacy, hint: true, tags: true }} />
                    ) : (
                      <p className="lycard-warning">{item.error}</p>
                    )}
                  </div>
                  {item.previousAnswers?.length ? <ExistingAnswers answers={item.previousAnswers} /> : null}
                </article>
              ))}
            </div>
            <Pager page={shown} total={filtered.length} set={paginate} />
          </div>
        )}
      </div>
    </Modal>
  )
}
