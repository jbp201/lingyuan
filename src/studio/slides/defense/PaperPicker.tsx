import { useDeferredValue, useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import { errorText } from '../../model'
import {
  labels,
  placeOf,
  personalText,
  textPosition,
  type Excerpt,
  type PaperItem,
  type PaperParts,
} from './model'
import { Numbers } from './PlotFields'
import { quoteFor } from './sources'
import { omittedMarkers } from './references'

export type Purpose = 'add' | 'replace' | 'title' | 'aside' | 'notes' | 'crop'
const titles: Record<Purpose, string> = {
  add: '从论文选材料',
  replace: '重选论文材料',
  title: '选原文作标题',
  aside: '选原文作说明',
  notes: '附到演讲备注',
  crop: '调整原文范围',
}
const actions: Record<Purpose, string> = {
  add: '加入编排',
  replace: '替换本页材料',
  title: '用作标题',
  aside: '放在本页',
  notes: '加入备注',
  crop: '采用这段原文',
}
export type Picked = { item: PaperItem; span?: Excerpt }
interface Props {
  purpose: Purpose
  parts: PaperParts
  initial?: Excerpt
  room: number
  close: () => void
  take: (items: Picked[]) => void
}
export function PaperPicker({ purpose, parts, initial, room, close, take }: Props) {
  const [chapter, choose] = useState('')
  const [kind, narrow] = useState('')
  const [query, type] = useState('')
  const [limit, more] = useState(30)
  const [selected, pick] = useState(() => new Set(initial ? [initial.item.id] : ([] as string[])))
  const [focus, show] = useState(initial?.item)
  const [spans, select] = useState(
    () => new Map<string, Excerpt>(initial ? [[initial.item.id, initial]] : []),
  )
  const [invalid, flag] = useState(new Map<string, string>())
  const source = purpose === 'add' || purpose === 'replace'
  const crop = purpose === 'crop'
  const multiple = purpose === 'add' || purpose === 'notes'
  const deferred = useDeferredValue(query.trim().toLowerCase())
  const available = useMemo(
    () =>
      parts.items.filter((item) =>
        source
          ? item.kind !== 'speaker'
          : item.kind === 'text' || (purpose === 'notes' && item.kind === 'speaker'),
      ),
    [parts, purpose, source],
  )
  const filtered = useMemo(
    () =>
      available.filter((item) => {
        if (chapter && !item.ancestors.includes(chapter)) return false
        if (kind === 'visual' ? !['figure', 'table'].includes(item.kind) : kind && kind !== item.kind)
          return false
        return (
          !deferred ||
          [item.heading, item.label, item.text, placeOf(item)].join(' ').toLowerCase().includes(deferred)
        )
      }),
    [available, chapter, kind, deferred],
  )
  const chosen = available.filter((item) => selected.has(item.id))
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of available) for (const key of row.ancestors) map.set(key, (map.get(key) ?? 0) + 1)
    return map
  }, [available])
  const eligible = filtered.filter((row) => !row.problem)
  const all = eligible.every((row) => selected.has(row.id))
  function bulk() {
    const next = new Set(selected)
    const errors = new Map(invalid)
    for (const row of eligible) {
      if (all) {
        next.delete(row.id)
        errors.delete(row.id)
      } else next.add(row.id)
    }
    pick(next)
    flag(errors)
    show(available.find((row) => next.has(row.id)))
  }
  const unresolved = chosen.find((item) => invalid.has(item.id))
  const error = unresolved
    ? placeOf(unresolved) + ' · ' + invalid.get(unresolved.id)
    : purpose === 'add' && chosen.length > room
      ? `目前最多再加 ${room} 条，实际页数还需计入封面、续页和备查。`
      : ''
  function reset(id: string) {
    if (invalid.has(id)) {
      const next = new Map(invalid)
      next.delete(id)
      flag(next)
    }
  }
  const hidden = chosen.length - filtered.filter((item) => selected.has(item.id)).length
  function toggle(item: PaperItem) {
    const next = new Set(multiple ? selected : [])
    if (next.has(item.id)) next.delete(item.id)
    else next.add(item.id)
    pick(next)
    show(next.has(item.id) ? item : available.find((row) => next.has(row.id)))
    if (!next.has(item.id)) reset(item.id)
  }
  function selectText(item: PaperItem, start: number, end: number) {
    if (start === end) return
    const next = new Map(spans)
    try {
      next.set(item.id, quoteFor(item, { start, end }))
      reset(item.id)
    } catch (e) {
      flag(new Map(invalid).set(item.id, errorText(e)))
    }
    select(next)
  }
  const highlighted = focus && spans.get(focus.id)
  function complete() {
    if (error || !chosen.length) return
    take(chosen.map((item) => ({ item, span: spans.get(item.id) })))
  }
  return (
    <Dialog
      wide
      title={titles[purpose]}
      onClose={close}
      footer={
        <>
          {error && (
            <p className="lydf-error lyx-error" role="alert">
              {error}
            </p>
          )}
          <Button onClick={close}>取消</Button>
          <Button tone="primary" icon={Check} onClick={complete} disabled={!chosen.length || !!error}>
            {actions[purpose]}
            {multiple ? ' ' + chosen.length + ' 条' : ''}
          </Button>
        </>
      }
    >
      <div className="lydf-stack">
        <p className="lydf-tip">
          {source
            ? '材料按原稿顺序加入。点「核对」可选段内连续文字，默认使用整段。原稿讲稿请从备注单独选择。'
            : purpose === 'notes'
              ? '只写入本页讲者备注。含备注的 PPTX 可以看到这些文字。'
              : '选择一段真实原文。可在下方框内选取连续片段，不能改写为其他文字。'}
        </p>
        {!crop && (
          <>
            <label className="lydf-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="检索论文材料"
                value={query}
                placeholder="查找章节、原句和图表题注"
                onChange={(e) => {
                  type(e.target.value)
                  more(30)
                }}
              />
            </label>
            <div className="lydf-fields">
              <label className="lyx-field">
                论文位置
                <select
                  value={chapter}
                  onChange={(e) => {
                    choose(e.target.value)
                    more(30)
                  }}
                >
                  <option value="">所有章节</option>
                  {parts.chapters
                    .filter((c) => counts.has(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {'　'.repeat(Math.max(0, c.level - 2))}
                        {c.title.slice(0, 76)} · {counts.get(c.id)} 条 · 第 {c.line} 行
                      </option>
                    ))}
                </select>
              </label>
              <label className="lyx-field">
                材料类型
                <select
                  value={kind}
                  onChange={(e) => {
                    narrow(e.target.value)
                    more(30)
                  }}
                >
                  <option value="">全部材料</option>
                  {source && <option value="visual">图与表</option>}
                  {Object.entries(labels)
                    .filter(([key]) => available.some((t) => t.kind === key))
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className="lyx-line lydf-wrap">
              <small>
                找到 {filtered.length} 条 · 已选 {chosen.length} 条
              </small>
              {purpose === 'add' && !!(chapter || kind || deferred) && (
                <Button
                  tone="soft"
                  disabled={!eligible.length || deferred !== query.trim().toLowerCase()}
                  onClick={bulk}
                >
                  {all && eligible.length ? '取消勾选结果' : '勾选可用结果'}
                </Button>
              )}
              {multiple && chosen.length > 0 && (
                <Button
                  onClick={() => {
                    pick(new Set())
                    select(new Map())
                    show(undefined)
                    flag(new Map())
                  }}
                >
                  清空选择
                </Button>
              )}
            </div>
            {hidden > 0 && <p className="lydf-warn">还有 {hidden} 条已选材料被筛选隐藏，仍会加入。</p>}
            <div className="lydf-items">
              {filtered.slice(0, limit).map((item) => (
                <div key={item.id} data-selected={selected.has(item.id)}>
                  <label>
                    <input
                      name={multiple ? undefined : 'lydf-source'}
                      type={multiple ? 'checkbox' : 'radio'}
                      aria-label={`选择${labels[item.kind]} · ${placeOf(item)}`}
                      disabled={!!item.problem}
                      checked={selected.has(item.id)}
                      onChange={() => toggle(item)}
                    />
                    <span>
                      <small>
                        {personalText(item) ? '个人记录' : labels[item.kind]} · {item.heading} ·{' '}
                        {placeOf(item)}
                      </small>
                      <strong>{item.label.slice(0, 115)}</strong>
                      {item.problem && <small className="lyx-error">{item.problem}</small>}
                    </span>
                  </label>
                  {multiple && selected.has(item.id) && (
                    <Button
                      label={`查看${placeOf(item)}`}
                      onClick={() => {
                        show(item)
                      }}
                    >
                      {spans.has(item.id) ? '已截取' : '核对'}
                    </Button>
                  )}
                </div>
              ))}
              {filtered.length > limit && <Button onClick={() => more(limit + 30)}>显示更多</Button>}
              {!filtered.length && <p className="lyx-muted">没有符合条件的材料。请切换章节或检查原稿。</p>}
            </div>
          </>
        )}
        {focus && (
          <div className="lydf-stack lydf-selection">
            <strong>
              {focus.heading} · {placeOf(focus)}
            </strong>
            {focus.kind === 'text' || focus.kind === 'speaker' ? (
              <>
                <textarea
                  key={focus.id}
                  rows={5}
                  readOnly
                  value={focus.text}
                  aria-label="核对原文并选择片段"
                  onSelect={(e) =>
                    selectText(focus, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)
                  }
                />
                <div className="lyx-line lydf-wrap">
                  <small>
                    {highlighted
                      ? `已选 ${highlighted.end - highlighted.start} 字 · ${textPosition(highlighted)}`
                      : '默认带入整段，可选取框内文字缩小范围。'}
                  </small>
                  {(highlighted || invalid.has(focus.id)) && (
                    <Button
                      onClick={() => {
                        const next = new Map(spans)
                        next.delete(focus.id)
                        select(next)
                        reset(focus.id)
                      }}
                    >
                      使用整段
                    </Button>
                  )}
                </div>
                {highlighted && (
                  <blockquote>{highlighted.item.text.slice(highlighted.start, highlighted.end)}</blockquote>
                )}
                {highlighted && purpose !== 'notes' && omittedMarkers(highlighted) && (
                  <p className="lydf-warn">
                    原段还有引文或脚注标记未选中。需要相应出处时，请扩大选区或使用整段。
                  </p>
                )}
              </>
            ) : focus.figure ? (
              <img src={focus.figure.data} alt={focus.caption || '已选插图'} />
            ) : focus.grid ? (
              <Numbers grid={focus.grid} />
            ) : (
              <p>{focus.text}</p>
            )}
          </div>
        )}
        {!!parts.messages.length && (
          <details className="lyx-details">
            <summary>材料提取提示</summary>
            {parts.messages.slice(0, 20).map((message, i) => (
              <p key={i}>{message}</p>
            ))}
          </details>
        )}
      </div>
    </Dialog>
  )
}
