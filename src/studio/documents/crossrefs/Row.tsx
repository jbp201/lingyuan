import { useState } from 'react'
import { Check, ChevronDown, ChevronRight, MapPin } from 'lucide-react'
import { isFigure } from '../../media'
import { splitTableRow } from '../../sheets/delimited'
import type { Paper } from '../../model'
import { Button } from '../../shared'
import type { Line, Reference, Target } from './audit'
import { changeFor, tracked, type Change } from './edits'
import type { Span } from './numbers'

export const brief = (s: string, n = 64) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const caption = (item: Target) =>
  [item.printed?.raw ?? item.kind, brief(item.title, 44), '第 ' + item.line + ' 行'].join(' · ')

export function Fragment({
  row,
  preview,
}: {
  row: Line
  preview?: { left: string; raw: string; right: string }
}) {
  if (row.type === 'reference') {
    const ref = preview ?? row.value
    return (
      <>
        {ref.left}
        <mark>{ref.raw}</mark>
        {ref.right}
      </>
    )
  }
  if (row.type === 'orphan') return <>{brief(row.value.title, 100)}</>
  const { printed, title, kind } = row.value
  return (
    <>
      <b>{printed?.raw ?? kind}</b>　{brief(title, 104)}
    </>
  )
}

type Actions = {
  paper: Paper
  entries: Target[]
  row: Line
  selected?: Change
  choose: (value?: Change) => void
  go: (spot: Span) => void
  edit: (item: Target) => void
  showUses: (item: Target) => void
}

// Only render the object explicitly requested by the user. Render table
// cells as plain text, never as Markdown, HTML, formulas or image sources.
function ObjectPreview({ item, paper }: { item: Target; paper: Paper }) {
  const [failed, fail] = useState(false)
  if (item.kind === '图') {
    const image = item.block.image && paper.figures?.[item.block.image]
    if (!isFigure(image) || failed) return <p className="lyx-muted">无法预览这张本机图片，请定位后核对。</p>
    return (
      <div className="lyxr-object">
        <img src={image.data} onError={() => fail(true)} alt={brief(item.title)} />
        <small>{caption(item)}</small>
      </div>
    )
  }
  const rows = paper.text
    .slice(item.block.at, item.block.end)
    .split('\n', 6)
    .filter((_, i) => i !== 1)
    .map((line) => splitTableRow(line.slice(0, 2400)).slice(0, 5))
  return (
    <div className="lyxr-object">
      <div className="lyxr-scroll" tabIndex={0} role="region" aria-label="表格内容预览">
        <table>
          <thead>
            <tr>
              {rows[0].map((v, i) => (
                <th scope="col" key={i}>
                  {brief(v, 44)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((r, y) => (
              <tr key={y}>
                {r.map((v, x) => (
                  <td key={x}>{brief(v, 44)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>{caption(item)} · 最多显示前 5 列和 4 行数据，长文本截短。</small>
    </div>
  )
}

type Show = { active?: Target; view: (item?: Target) => void }
function Matches({
  items,
  label,
  go,
  active,
  view,
}: { items: Target[]; label: string; go: (v: Span) => void } & Show) {
  if (!items.length) return null
  return (
    <div className="lyxr-match">
      <span>{label}</span>
      <div>
        {items.slice(0, 4).map((item) => (
          <div key={item.at} className="lyxr-candidate">
            <button type="button" onClick={() => go(item)} title="定位到这条题注">
              {caption(item)}
              <MapPin size={14} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={'预览第 ' + item.line + ' 行的' + item.kind}
              aria-expanded={active === item}
              onClick={() => view(active === item ? undefined : item)}
            >
              {active === item ? '收起' : '看' + item.kind}
            </button>
          </div>
        ))}
        {items.length > 4 && <small>其余 {items.length - 4} 条请在「图表」中查看。</small>}
      </div>
    </div>
  )
}

function Destinations({
  row,
  refItem,
  paper,
  entries,
  selected,
  choose,
  go,
  locked,
}: Actions & { refItem: Reference; locked: boolean }) {
  const { current, alternatives } = refItem
  const options = entries.filter(
    (t) => t.kind === refItem.kind && t.printed && !t.repeated && t.printed.digits !== refItem.digits,
  )
  const written = alternatives.filter((t) => t.source?.key === refItem.key)
  const prior = alternatives.filter((t) => !written.includes(t))
  const specific = alternatives.length === 1 && changeFor(row, alternatives[0])
  const staged = selected?.target
  const [active, view] = useState<Target>()
  const lookup = { go, active, view }
  function pointTo(change?: Change) {
    if (active !== change?.target) view(undefined)
    choose(change)
  }
  return (
    <>
      <Matches items={current} label="当前题注" {...lookup} />
      <Matches items={written} label={'原稿' + refItem.key + ' 现为'} {...lookup} />
      <Matches items={prior} label={'旧稿' + refItem.key + ' 现为'} {...lookup} />
      {active && (current.includes(active) || alternatives.includes(active)) && (
        <ObjectPreview key={active.at} item={active} paper={paper} />
      )}
      {locked ? (
        <p className="lyxr-warn">该数字有批注。请先定位原句，在「审阅」中核对。</p>
      ) : !options.length && current.length === 1 ? null : !options.length ? (
        <p className="lyx-muted">没有唯一编号的同类题注。请先在「图表」中核对题注与排版。</p>
      ) : (
        <>
          <div className="lyxr-set">
            <label className="lyxr-select">
              <span>改为指向</span>
              <select
                value={staged?.at ?? ''}
                aria-label={'第 ' + row.value.line + ' 行 ' + refItem.raw + ' 改为指向'}
                onChange={(e) => {
                  const target =
                    e.target.value === '' ? undefined : options.find((t) => t.at === Number(e.target.value))
                  pointTo(target ? changeFor(row, target) : undefined)
                }}
              >
                <option value="">保留原文</option>
                {options.map((t) => (
                  <option key={t.at} value={t.at}>
                    {caption(t)}
                  </option>
                ))}
              </select>
            </label>
            {selected ? (
              <Button onClick={() => pointTo()}>取消选择</Button>
            ) : (
              specific && (
                <Button tone="soft" onClick={() => pointTo(specific)}>
                  选 {specific.target.printed?.raw}
                </Button>
              )
            )}
          </div>
          {staged && !current.includes(staged) && !alternatives.includes(staged) && (
            <>
              <Matches items={[staged]} label="拟指向" {...lookup} />
              {active === staged && <ObjectPreview key={active.at} item={active} paper={paper} />}
            </>
          )}
        </>
      )}
    </>
  )
}

function Details(props: Actions) {
  const { row, selected, paper, choose, edit, showUses } = props
  if (row.type === 'orphan')
    return <p className="lyx-muted">表题与表格之间最多留一个空行。请定位后检查表头与分隔线。</p>
  const token = row.type === 'reference' ? row.value : row.value.source
  const locked = !!token && !!tracked(paper, { at: token.end - token.digits.length, end: token.end })
  if (row.type === 'reference') return <Destinations {...props} refItem={row.value} locked={locked} />
  const item = row.value
  const update = changeFor(row, item)
  return (
    <>
      <p className="lyx-muted">
        {item.printed && !item.repeated && !item.uses && '未识别到同号正文引用，请核对是否需要引用。'}
        {item.outside && '在编号章节外，保留原题注。'}
        {item.prior && '旧稿排作 ' + item.prior.raw + '。'}
        {item.source && '原稿写作 ' + item.source.raw + '，当前排作 ' + item.printed?.raw + '。'}
        {item.repeated && '重号不能用作修改目标，请先核对题注。'}
        {item.untitled && '未填写题注的对象不参与自动编号。'}
      </p>
      {update && locked && <p className="lyxr-warn">原稿题号有批注，请先在「审阅」中核对。</p>}
      <div className="lyxr-set">
        <Button tone="outline" onClick={() => edit(item)}>
          编辑题注
        </Button>
        {!!item.uses && (
          <Button tone="outline" onClick={() => showUses(item)}>
            查看 {item.uses} 处同号引用
          </Button>
        )}
        {update && !locked && (
          <Button tone="soft" onClick={() => choose(selected ? undefined : update)}>
            {selected ? '取消同步' : '同步原稿题号'}
          </Button>
        )}
      </div>
    </>
  )
}

export default function Row(props: Actions & { expanded: boolean; toggle: () => void }) {
  const { row, expanded, toggle, go, selected } = props
  const spot = row.value
  const label =
    row.type === 'reference'
      ? '正文引用'
      : row.type === 'orphan'
        ? '独立表题'
        : row.value.kind === '图'
          ? '图片'
          : '表格'
  const Icon = expanded ? ChevronDown : ChevronRight
  const mark =
    row.type === 'reference' ? row.value.raw : row.type === 'object' ? row.value.printed?.raw : undefined
  const usage =
    row.type === 'object' && row.value.printed && !row.value.repeated
      ? row.value.uses
        ? row.value.uses + ' 处同号引用'
        : '未匹配正文引用'
      : undefined
  return (
    <li className="lyxr-row" data-open={expanded}>
      <div className="lyxr-summary">
        <button type="button" className="lyxr-expand" aria-expanded={expanded} onClick={toggle}>
          <Icon size={15} aria-hidden />
          <span>
            <span className="lyxr-meta">
              <span>第 {spot.line} 行</span>
              {selected ? (
                <b className="lyxr-chosen">
                  <Check size={13} />
                  {selected.before} → {selected.after}
                </b>
              ) : (
                <b data-issue={!!spot.problem}>{spot.problem || usage || label}</b>
              )}
            </span>
            <span className="lyxr-fragment">
              <Fragment row={row} />
            </span>
          </span>
        </button>
        <Button
          icon={MapPin}
          label={'定位第 ' + spot.line + ' 行' + label + (mark ? ' ' + mark : '')}
          onClick={() => go(spot)}
        />
      </div>
      {expanded && (
        <div className="lyxr-detail">
          <Details {...props} />
        </div>
      )}
    </li>
  )
}
