import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, FilePlus2, Trash2 } from 'lucide-react'
import { Button, useStudio } from '../../shared'
import { errorText } from '../../model'
import { columnName } from '../delimited'
import { rangeName, type Range } from '../ranges'
import { active, loadLocal, loadSaved, shelves } from './files'
import {
  addSource,
  area,
  ensureRoom,
  safeName,
  short,
  sourceProblem,
  type Batch,
  type Input,
  type Run,
  type Source,
} from './model'
import { cellAt } from './values'
import { compatibleHeaders, firstCandidate } from './plan'

const sample = (v: Source, y: number) =>
  v.sheet.rows[y]
    ?.map((s, x) => (s ? short(cellAt(v, y, x, true).text, 24) : ''))
    .filter(Boolean)
    .slice(0, 5)
    .join(' · ') ?? ''
function Selected({
  item,
  patch,
  selection,
  inputs,
  change,
}: {
  item: Input
  patch: (next: Input) => void
  selection?: Range
  inputs: Input[]
  change: (items: Input[]) => void
}) {
  const { src } = item
  const chosen = area(item)
  const y = chosen?.top ?? src.first
  const start = item.left,
    width = item.right - start + 1
  const columns = Array.from({ length: width }, (_, i) => start + i).filter(
    (x) => !src.hints?.hiddenColumns.has(x),
  )
  const visible: number[] = [y]
  for (let n = y + 1; n <= Math.min(src.last, chosen?.bottom ?? src.last) && visible.length < 3; n++) {
    if (src.hints?.hiddenRows.has(n) || !src.sheet.rows[n]?.length) continue
    visible.push(n)
  }
  const suggested = firstCandidate(src)
  const peers = compatibleHeaders(inputs, item)
  const selected =
    selection &&
    selection.top < selection.bottom &&
    selection.bottom < src.sheet.rows.length &&
    selection.right < src.width
  function changeRange(header: string, last: string, left = item.left, right = item.right) {
    patch({
      ...item,
      header,
      last,
      left,
      right,
      rules: header === item.header && left === item.left && right === item.right ? item.rules : {},
    })
  }
  return (
    <div className="lyss-selection">
      <div className="lyss-bounds">
        <label className="lyx-field">
          来源标记
          <input
            value={item.alias}
            maxLength={150}
            onChange={(e) => patch({ ...item, alias: e.target.value })}
          />
        </label>
        <label className="lyx-field">
          表头行
          <input
            type="number"
            inputMode="numeric"
            value={item.header}
            min={1}
            max={src.sheet.rows.length - 1}
            onChange={(e) => changeRange(e.target.value, item.last)}
          />
        </label>
        <label className="lyx-field">
          末行
          <input
            type="number"
            inputMode="numeric"
            value={item.last}
            min={Number(item.header) + 1}
            max={src.sheet.rows.length}
            onChange={(e) => changeRange(item.header, e.target.value)}
          />
        </label>
      </div>
      {!!Object.keys(item.rules).length && <small>变更表头行或列范围将重置本表的对应关系。</small>}
      {(selected || item.left > 0 || item.right !== src.width - 1) && (
        <div className="lyss-line">
          {selected && (
            <Button
              tone="outline"
              onClick={() =>
                changeRange(
                  String(selection.top + 1),
                  String(selection.bottom + 1),
                  selection.left,
                  selection.right,
                )
              }
            >
              使用选区 {rangeName(selection)}
            </Button>
          )}
          <Button
            onClick={() => changeRange(String(src.first + 1), String(src.last + 1), 0, src.width - 1)}
          >
            恢复整表
          </Button>
        </div>
      )}
      {suggested > 0 && +item.header === src.first + 1 && (
        <div className="lyss-line">
          <small>首行可能是标题。下一行是「{short(sample(src, suggested - 1), 64)}」。</small>
          <Button tone="soft" onClick={() => changeRange(String(suggested), item.last)}>
            改用第 {suggested} 行作表头
          </Button>
        </div>
      )}
      {peers.size > 0 && (
        <details className="lyss-types">
          <summary>还有 {peers.size} 张表使用相同列名</summary>
          {[...peers].map(([other, n]) => (
            <small key={other.src.id}>
              {other.alias} · {other.src.sheet.name} · 建议采用第 {n} 行
            </small>
          ))}
          <Button
            tone="soft"
            onClick={() =>
              change(
                inputs.map((v) => {
                  const candidate = peers.get(v)
                  return candidate ? { ...v, header: String(candidate) } : v
                }),
              )
            }
          >
            同时采用这些表头
          </Button>
        </details>
      )}
      <div className="lyss-table" role="region" tabIndex={0} aria-label="所选表头与原始样本">
        <table>
          <thead>
            <tr>
              <th>原行</th>
              {columns.map((x) => (
                <th key={x}>{columnName(x)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, i) => (
              <tr key={row} data-header={i === 0}>
                <th scope="row">{row + 1}</th>
                {columns.map((x) => (
                  <td key={x}>{short(cellAt(src, row, x, true).text, 60)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        来源为「{src.title}」中的「{src.sheet.name}」。列号与行号按原表计，样本长文本已截短。
      </small>
    </div>
  )
}

interface Props {
  current: Batch
  workId: string
  tab: number
  inputs: Input[]
  selection?: Range
  change: (v: Input[]) => void
  run: Run
}
type View = '当前工作簿' | '作品库' | '本机文件'

export default function Sources({ current, workId, inputs, change, tab, selection, run }: Props) {
  const { scope } = useStudio()
  const [mode, setMode] = useState<View>('当前工作簿')
  const [library, show] = useState<Awaited<ReturnType<typeof shelves>>>([])
  const [book, select] = useState<Batch>()
  const [files, hold] = useState<Batch[]>([])
  const [which, switchFile] = useState('')
  const [expanded, expand] = useState<string>()
  const [errors, report] = useState<string[]>([])
  const file = useRef<HTMLInputElement>(null)
  const batch =
    mode === '当前工作簿'
      ? current
      : mode === '作品库'
        ? book
        : (files.find((v) => v.id === which) ?? files[0])

  function choose(next: View) {
    setMode(next)
    report([])
    if (next === '作品库')
      run('读取工作簿目录', async (signal) => {
        const list = await shelves(scope, workId, signal)
        active(scope, signal)
        show(list)
      })
  }
  function open(id: string) {
    if (!id) {
      select(undefined)
      return
    }
    run('读取所选工作簿', async (signal) => {
      const source = await loadSaved(id, scope, signal)
      active(scope, signal)
      select(source)
    })
  }
  function add(src: Source) {
    report([])
    try {
      const updated = addSource(inputs, src)
      change(updated)
      if (firstCandidate(src)) expand(src.id)
    } catch (e) {
      report([errorText(e)])
    }
  }
  function addAll(group: Batch) {
    report([])
    try {
      const values = group.choices.reduce(addSource, inputs)
      change(values)
      const check = values.slice(inputs.length).find((v) => firstCandidate(v.src))
      if (check) expand(check.src.id)
    } catch (e) {
      report([errorText(e)])
    }
  }
  function remove(id: string) {
    report([])
    if (expanded === id) expand(undefined)
    change(inputs.filter((item) => item.src.id !== id))
  }
  function move(i: number, j: number) {
    const next = inputs.slice()
    next.splice(j, 0, next.splice(i, 1)[0])
    change(next)
  }
  function local(list: File[]) {
    if (!list.length) return
    report([])
    run('按选择顺序读取文件', async (signal) => {
      let added = inputs
      const groups = files.slice(),
        issues: string[] = []
      for (const item of list) {
        try {
          active(scope, signal)
          const loaded = await loadLocal(item, scope, signal)
          active(scope, signal)
          if (!loaded.choices.length) throw Error('没有可用明细，请检查可见表头和数据行。')
          const pool = [...added.map((v) => v.src), ...groups.flatMap((g) => g.choices), ...loaded.choices]
          ensureRoom([...new Map(pool.map((v) => [v.id, v])).values()], true)
          if (loaded.choices.length === 1) {
            added = addSource(added, loaded.choices[0])
            change(added)
            if (firstCandidate(loaded.choices[0])) expand(loaded.choices[0].id)
          } else {
            groups.push(loaded)
            hold(groups.slice())
            switchFile(loaded.id)
          }
        } catch (e) {
          active(scope, signal)
          issues.push(safeName(item.name) + ' · ' + short(errorText(e), 150))
          report(issues.slice())
        }
      }
    })
  }
  return (
    <>
      <div className="lyss-tabs" role="group" aria-label="添加来源">
        {(['当前工作簿', '作品库', '本机文件'] as const).map((v) => (
          <button type="button" key={v} aria-pressed={mode === v} onClick={() => choose(v)}>
            {v}
          </button>
        ))}
      </div>
      {mode === '作品库' &&
        (library.length ? (
          <label className="lyx-field">
            已保存的工作簿
            <select value={book?.id.slice(6) ?? ''} onChange={(e) => open(e.target.value)}>
              <option value="">选择一份工作簿</option>
              {library.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} · {new Date(v.updatedAt).toLocaleString('zh-CN', { hour12: false })}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <small>作品库里没有其他已保存的工作簿。</small>
        ))}
      {mode === '本机文件' && (
        <>
          <div className="lyss-line">
            <input
              type="file"
              ref={file}
              hidden
              multiple
              accept=".xlsx,.csv,.tsv"
              onChange={(e) => {
                const values = Array.from(e.currentTarget.files ?? [])
                e.currentTarget.value = ''
                local(values)
              }}
            />
            <Button icon={FilePlus2} tone="outline" onClick={() => file.current?.click()}>
              选择文件
            </Button>
            <small>XLSX、CSV、TSV · 可多选，临时文件不加入作品库。</small>
          </div>
          <small>仅一张可用明细表时直接加入，多张时逐一勾选。只汇入可见行列。</small>
          {!!files.length && (
            <label className="lyx-field">
              多工作表文件
              <select value={batch?.id ?? ''} onChange={(e) => switchFile(e.target.value)}>
                {files.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    {i + 1} · {v.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      {batch &&
        batch.choices.length >= 3 &&
        batch.choices.some((s) => !inputs.some((v) => v.src.id === s.id)) && (
          <div className="lyss-line">
            <Button tone="outline" onClick={() => addAll(batch)}>
              加入本簿全部明细 · {batch.choices.length} 张
            </Button>
          </div>
        )}
      {batch &&
        (batch.choices.length ? (
          <div className="lyss-picker">
            {batch.choices.map((src) => {
              const checked = inputs.some((v) => v.src.id === src.id)
              return (
                <label key={src.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => (checked ? remove(src.id) : add(src))}
                  />
                  <span>
                    <strong>{src.sheet.name}</strong>
                    <small>
                      {src.last + 1} 行 · {short(sample(src, src.first), 72)}
                    </small>
                  </span>
                </label>
              )
            })}
          </div>
        ) : (
          <small>这份工作簿没有包含表头和明细的普通表。透视报表请改选原始明细。</small>
        ))}
      {errors.length > 0 && (
        <div role="alert" className="lyss-error">
          {errors.map((e, i) => (
            <p key={i}>{e}</p>
          ))}
          {!!files.length && (
            <Button
              onClick={() => {
                hold([])
                switchFile('')
                report([])
              }}
            >
              清空候选列表，保留已选来源
            </Button>
          )}
        </div>
      )}
      <div className="lyss-section">
        <strong>已选 {inputs.length} 张明细表</strong>
        <small>{inputs.length ? '点来源调整表头、范围或顺序。' : '请至少选择两张明细表。'}</small>
      </div>
      {!!inputs.length && (
        <ol className="lyss-items">
          {inputs.map((item, i) => {
            const { src } = item
            const problem = sourceProblem(inputs, item)
            const opened = expanded === src.id
            const hints = src.hints
            const hidden = [
              src.hiddenSheets && src.hiddenSheets + ' 张表',
              hints?.hiddenRows.size && hints.hiddenRows.size + ' 行',
              hints?.hiddenColumns.size && hints.hiddenColumns.size + ' 列',
            ]
              .filter(Boolean)
              .join('、')
            const range = area(item)
            return (
              <li key={src.id}>
                <div className="lyss-item" data-open={opened}>
                  <button
                    className="lyss-open"
                    type="button"
                    aria-expanded={opened}
                    onClick={() => expand(opened ? undefined : src.id)}
                  >
                    <ChevronDown size={15} />
                    <span>
                      <b>
                        {i + 1}　{item.alias || src.title} · {src.sheet.name}
                      </b>
                      <small>
                        {src.origin === 'current'
                          ? '当前编辑稿'
                          : src.origin === 'library'
                            ? '本机作品'
                            : '临时文件'}{' '}
                        · {range ? rangeName(range) + ' · 第 ' + item.header + ' 行表头' : '请设置范围'}
                      </small>
                      {!!hidden && <small>已略过隐藏内容 · {hidden}</small>}
                      {!!problem && <small className="lyss-error">{problem}</small>}
                    </span>
                  </button>
                  <div className="lyss-actions">
                    <Button
                      label={'上移来源 ' + (i + 1)}
                      icon={ArrowUp}
                      disabled={!i}
                      onClick={() => move(i, i - 1)}
                    />
                    <Button
                      label={'下移来源 ' + (i + 1)}
                      icon={ArrowDown}
                      disabled={i === inputs.length - 1}
                      onClick={() => move(i, i + 1)}
                    />
                    <Button label={'移除来源 ' + (i + 1)} icon={Trash2} onClick={() => remove(src.id)} />
                  </div>
                </div>
                {opened && (
                  <Selected
                    item={item}
                    inputs={inputs}
                    change={change}
                    selection={src.origin === 'current' && src.tab === tab ? selection : undefined}
                    patch={(v) => change(inputs.map((x) => (x === item ? v : x)))}
                  />
                )}
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}
