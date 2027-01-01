import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Settings2 } from 'lucide-react'
import { openStudio } from '../../core/app'
import type { Workbook } from '../../studio/model'
import Desk, { type CompareProps, type View } from '../manuscript/Desk'
import './sheet.css'
import {
  compareSheets,
  describe,
  find,
  namedKey,
  aspects,
  isAspect,
  type Choice,
  type Report,
} from './compare'
import { fieldName, short, type Mapping } from './table'
import { Difference, type Jump } from './Difference'
import Export from './Export'
import Fields, { setup, type Setup } from './Fields'

const types = [
  'all',
  'changed',
  'content',
  'formula',
  'type',
  'added',
  'removed',
  'review',
  'same',
] as const
function Changes({
  report,
  view,
  thread,
  close,
  back,
}: {
  report: Report
  view: View<Workbook>
  thread: string
  close: () => void
  back: () => void
}) {
  const { count, map, skipped } = report
  const [type, filter] = useState<Choice>('all')
  const [term, search] = useState('')
  const [index, pick] = useState(0)
  const selected = useMemo(() => find(report, type, term), [report, type, term])
  const current = selected[index]
  const size = 50
  const start = Math.floor(index / size) * size
  const page = selected.slice(start, start + size)
  const end = page.length + start
  const label = (v: Choice) => (v === 'all' ? '全部差异' : isAspect(v) ? aspects[v] : describe(report, v))
  const total = (v: Choice) =>
    v === 'all' ? report.rows.length - count.same : isAspect(v) ? report.changed[v] + ' 格' : count[v]
  const missing = map.oldOnly.length + map.newOnly.length
  const keys = map.keys.map((k) => fieldName(k.left) + ' → ' + fieldName(k.right)).join('，')
  const jump: Jump = (which, row, col) => {
    const source = which === 'left' ? view.older : view.current
    if (!source) return
    view.check(() => {
      openStudio({
        kind: 'sheet',
        itemId: source.id,
        locator: { sheet: map[which].index + 1, row: row + 1, column: col + 1 },
      })
      close()
    })
  }
  const action = (
    <button type="button" className="text-btn" onClick={back} disabled={view.busy}>
      <Settings2 size={15} />
      调整字段
    </button>
  )

  return (
    <div className="ly-scmp ly-scmp-result">
      <div className="ly-scmp-summary">
        <div>
          <strong>
            {count.changed} 组变化 · {report.cells} 格
          </strong>
          <span>
            新增 {count.added}　缺少 {count.removed}　待核对 {count.review} 组
          </span>
        </div>
        {action}
      </div>
      <details>
        <summary>
          配对依据 · 唯一匹配 {count.same + count.changed} 组{missing ? ' · 未配对 ' + missing + ' 列' : ''}
        </summary>
        <p>
          旧表「{map.left.name}」第 {map.left.header + 1}–{map.left.last + 1} 行　→　现表「{map.right.name}
          」第 {map.right.header + 1}–{map.right.last + 1} 行。跳过空行 {skipped.left} / {skipped.right}。
        </p>
        <p>编号　{keys}</p>
        <p>
          首尾空白、不可见字符、重复、空或公式编号留待核对，不计增减。只比较已配对列，公式按表达式逐字比较。相同结果可能对应不同的公式。
        </p>
        <p>
          比较字段　
          {map.values.map((p) => fieldName(p.left) + ' → ' + fieldName(p.right)).join('，') || '无'}
        </p>
        {!!map.oldOnly.length && <p>旧表未配对　{map.oldOnly.map(fieldName).join('，')}</p>}
        {!!map.newOnly.length && <p>现表未配对　{map.newOnly.map(fieldName).join('，')}</p>}
      </details>
      <div className="ly-scmp-dimensions" role="group" aria-label="按变化类型查看">
        {(Object.keys(aspects) as (keyof typeof aspects)[]).map((k) => (
          <button
            type="button"
            key={k}
            disabled={!report.changed[k]}
            aria-pressed={type === k}
            onClick={() => {
              filter(type === k ? 'all' : k)
              pick(0)
            }}
          >
            {aspects[k].slice(0, 2)} {report.changed[k]} 格
          </button>
        ))}
        {report.changed.type > 0 && <small>同一格可能涉及多类变化</small>}
      </div>
      <div className="ly-mcmp-search">
        <select
          aria-label="筛选编号结果"
          value={type}
          onChange={(e) => {
            filter(e.target.value as typeof type)
            pick(0)
          }}
        >
          {types.map((k) => (
            <option key={k} value={k}>
              {label(k)} · {total(k)}
            </option>
          ))}
        </select>
        <input
          className="input"
          type="search"
          value={term}
          placeholder="按编号查找"
          aria-label="按编号查找"
          onChange={(e) => {
            search(e.target.value)
            pick(0)
          }}
        />
      </div>
      {current ? (
        <>
          <div className="ly-mcmp-nav">
            <button type="button" aria-label="上一个编号" disabled={!index} onClick={() => pick(index - 1)}>
              <ChevronLeft size={17} />
            </button>
            <select aria-label="跳至编号" value={index} onChange={(e) => pick(Number(e.target.value))}>
              {!!start && <option value={start - 1}>上一批编号</option>}
              {page.map((r, i) => (
                <option value={start + i} key={i}>
                  {start + i + 1}/{selected.length}　{short(namedKey(r.keys), 65)} ·{' '}
                  {r.issue || describe(report, r.status)}
                </option>
              ))}
              {end < selected.length && <option value={end}>下一批编号</option>}
            </select>
            <button
              type="button"
              aria-label="下一个编号"
              disabled={index + 1 >= selected.length}
              onClick={() => pick(index + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <Difference
            key={type + ':' + index + ':' + current.left[0] + ':' + current.right[0]}
            report={report}
            group={current}
            jump={jump}
          />
        </>
      ) : (
        <p className="ly-mcmp-note">
          {!total('all') && type === 'all' && !term
            ? '可核对的编号和已配对字段中没有差异。'
            : '没有符合条件的记录。'}
        </p>
      )}
      {!map.values.length && <div className="ly-scmp-warning">只核对了编号，没有已配对的内容字段。</div>}
      <div className="ly-mcmp-foot">
        <span>点格子定位原表。公式只比原文，不重算。</span>
        <Export
          thread={thread}
          id={view.current.id}
          view={view}
          data={{
            report,
            rows: selected,
            category: label(type),
            search: !!term.trim(),
            titles: { left: view.older!.title, right: view.current.title },
            versions: {
              left:
                '第 ' +
                view.older!.revision +
                ' 版 · ' +
                new Date(view.older!.updatedAt).toLocaleString('zh-CN'),
              right:
                '第 ' +
                view.current.revision +
                ' 版 · ' +
                new Date(view.current.updatedAt).toLocaleString('zh-CN'),
            },
          }}
        />
      </div>
    </div>
  )
}

function SheetSession({
  view,
  thread,
  close,
}: {
  view: View<Workbook>
  thread: string
  close: () => void
}) {
  const [last, set] = useState(() => setup(view.older!.content, view.current.content))
  const [report, change] = useState<Report>()
  function start(selection: Setup, map: Mapping) {
    view.check(() => {
      set(selection)
      change(compareSheets(map))
    })
  }
  return report ? (
    <Changes report={report} thread={thread} view={view} close={close} back={() => change(undefined)} />
  ) : (
    <Fields
      before={view.older!.content}
      after={view.current.content}
      busy={view.busy}
      first={last}
      start={start}
    />
  )
}
export default function SheetDiff(props: CompareProps) {
  return (
    <Desk<Workbook> {...props} kind="sheet" title="对照旧表">
      {(view) => <SheetSession view={view} thread={props.thread} close={props.close} />}
    </Desk>
  )
}
