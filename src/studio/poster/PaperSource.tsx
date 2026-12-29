import { useDeferredValue, useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { Button, Dialog } from '../shared'
import { errorText, type Paper } from '../model'
import { type PaperParts, labels, personalText, placeOf, textPosition } from '../slides/defense/model'
import { defaultPlot, quoteFor } from '../slides/defense/sources'
import { PlotFields } from '../slides/defense/PlotFields'
import { fromPaper, type Selection } from './collect'
import type { Block } from './model'

interface Props {
  paper: Paper
  parts: PaperParts
  room: number
  close: () => void
  take: (blocks: Block[]) => void
}
export function PaperSource({ paper, parts, room, close, take }: Props) {
  const [chapter, choose] = useState('')
  const [filter, show] = useState('')
  const [query, search] = useState('')
  const deferred = useDeferredValue(query.trim().toLowerCase())
  const [limit, more] = useState(24)
  const [picked, pick] = useState(new Map<string, Selection>())
  const [focus, inspect] = useState('')
  const [include, attach] = useState(false)
  const [invalid, flag] = useState(new Map<string, string>())
  const [error, fail] = useState('')
  const available = useMemo(() => parts.items.filter((i) => i.kind !== 'speaker'), [parts])
  const visible = useMemo(
    () =>
      available.filter(
        (i) =>
          (!chapter || i.ancestors.includes(chapter)) &&
          (!filter || (filter === 'graph' ? !!(i.figure || i.grid) : i.kind === filter)) &&
          (!deferred ||
            [i.heading, i.label, i.text, placeOf(i)].join(' ').toLowerCase().includes(deferred)),
      ),
    [available, chapter, filter, deferred],
  )
  const counts = useMemo(() => {
    const totals = new Map<string, number>()
    for (const i of available) for (const key of i.ancestors) totals.set(key, (totals.get(key) ?? 0) + 1)
    return totals
  }, [available])
  const selected = useMemo(
    () => available.flatMap((i) => (picked.has(i.id) ? [picked.get(i.id)!] : [])),
    [available, picked],
  )
  const choices = visible.filter((i) => !i.problem)
  const all = choices.every((i) => picked.has(i.id))
  const hidden = selected.length - visible.filter((i) => picked.has(i.id)).length
  const ready = useMemo(() => {
    try {
      const result = fromPaper(paper, parts, selected, include)
      if (result.blocks.length > room) return { error: `还可放 ${room} 个区块。请减少选材。` }
      return { result }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [paper, parts, selected, include, room])
  const active = picked.get(focus)
  const { item, excerpt, plot } = active ?? {}
  function clearInvalid(id: string) {
    if (invalid.has(id)) {
      const next = new Map(invalid)
      next.delete(id)
      flag(next)
    }
  }
  function toggle(items: PaperParts['items'], selected: boolean) {
    const next = new Map(picked),
      problems = new Map(invalid)
    for (const i of items) {
      if (!selected) {
        next.delete(i.id)
        problems.delete(i.id)
      } else if (!next.has(i.id)) {
        next.set(i.id, { item: i, plot: defaultPlot(i) })
        if (next.size > 80) {
          fail('一次最多选 80 项，请先按章节或关键词缩小范围。')
          return
        }
      }
    }
    fail('')
    pick(next)
    flag(problems)
    inspect(selected ? (items[0]?.id ?? '') : next.has(focus) ? focus : (next.keys().next().value ?? ''))
  }
  function revise(change: Partial<Selection>) {
    if (!active) return
    pick(new Map(picked).set(focus, { ...active, ...change }))
    clearInvalid(focus)
    fail('')
  }
  const message = invalid.size ? [...invalid.values()][0] : ready.error || error
  const markers = selected.some(({ item }) =>
    /\[(?:@|\^)/.test([item.heading, item.text, item.caption].join(' ')),
  )
  return (
    <Dialog
      title="从论文选材"
      wide
      onClose={close}
      footer={
        <>
          {message && (
            <p className="lydf-error lyx-error" role="alert">
              {message}
            </p>
          )}
          <small className="lyx-flex">
            {ready.result &&
              `${ready.result.blocks.length} 个区块 · ${ready.result.characters.toLocaleString()} 字符`}
          </small>
          <Button onClick={close}>取消</Button>
          <Button
            icon={Check}
            tone="primary"
            disabled={!!message || !ready.result?.blocks.length}
            onClick={() => {
              if (!ready.result) return
              try {
                take(ready.result.blocks)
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
          按原稿顺序摘入，邻近的同节正文会合并。可截取原句、挑选表格列或改成图。批注、讲稿和代码块不带入。
        </p>
        <label className="lydf-search">
          <Search size={16} />
          <input
            aria-label="查找论文材料"
            type="search"
            placeholder="按关键词、章节或图题查找"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(24)
            }}
          />
        </label>
        <div className="lydf-fields">
          <label className="lyx-field">
            论文章节
            <select
              value={chapter}
              onChange={(e) => {
                choose(e.target.value)
                more(24)
              }}
            >
              <option value="">全部章节</option>
              {parts.chapters
                .filter((c) => counts.has(c.id))
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {'　'.repeat(Math.max(0, c.level - 2))}
                    {c.title.slice(0, 68)} · {counts.get(c.id)} 项
                  </option>
                ))}
            </select>
          </label>
          <label className="lyx-field">
            材料类型
            <select
              value={filter}
              onChange={(e) => {
                show(e.target.value)
                more(24)
              }}
            >
              <option value="">全部材料</option>
              <option value="graph">图与表</option>
              <option value="text">正文</option>
              <option value="figure">插图</option>
              <option value="table">表格</option>
              <option value="formula">公式原文</option>
            </select>
          </label>
        </div>
        <div className="lyx-wrap">
          <small>
            {visible.length} 项 · 已选 {selected.length} 项
          </small>
          {!!(chapter || filter || deferred) && (
            <Button
              tone="soft"
              disabled={!choices.length || deferred !== query.trim().toLowerCase()}
              onClick={() => toggle(choices, !all)}
            >
              {all && choices.length ? '取消勾选结果' : '勾选可用结果'}
            </Button>
          )}
          {!!selected.length && (
            <Button
              onClick={() =>
                toggle(
                  selected.map((s) => s.item),
                  false,
                )
              }
            >
              清空选择
            </Button>
          )}
        </div>
        {hidden > 0 && <p className="lydf-warn">还有 {hidden} 项已选材料被筛选隐藏，仍会加入。</p>}
        <div className="lydf-items">
          {visible.slice(0, limit).map((i) => (
            <div key={i.id} data-selected={picked.has(i.id)}>
              <label>
                <input
                  aria-label={`选择${labels[i.kind]} · ${placeOf(i)}`}
                  type="checkbox"
                  checked={picked.has(i.id)}
                  disabled={!!i.problem}
                  onChange={(e) => toggle([i], e.target.checked)}
                />
                <span>
                  <small>
                    {personalText(i) ? '个人记录' : labels[i.kind]} · {i.heading} · {placeOf(i)}
                  </small>
                  <strong>{i.label}</strong>
                  {i.problem && <small className="lyx-error">{i.problem}</small>}
                </span>
              </label>
              {picked.has(i.id) && (
                <Button label={`查看${placeOf(i)}`} onClick={() => inspect(i.id)}>
                  {picked.get(i.id)?.excerpt ? '已摘取' : i.grid ? '图表选项' : '核对'}
                </Button>
              )}
            </div>
          ))}
          {visible.length > limit && <Button onClick={() => more(limit + 24)}>继续显示</Button>}
          {!visible.length && <p className="lyx-muted">没有匹配的材料。可切换章节或回到文稿核对原文。</p>}
        </div>
        {item && (
          <div className="lydf-stack lydf-selection">
            <strong>
              {item.heading} · {placeOf(item)}
            </strong>
            {item.kind === 'text' ? (
              <>
                <textarea
                  key={item.id}
                  rows={5}
                  readOnly
                  aria-label="核对原文并截取片段"
                  value={item.text}
                  onSelect={(e) => {
                    const { selectionStart: start, selectionEnd: end } = e.currentTarget
                    if (start === end) return
                    try {
                      revise({ excerpt: quoteFor(item, { start, end }) })
                    } catch (err) {
                      flag(new Map(invalid).set(item.id, placeOf(item) + ' · ' + errorText(err)))
                    }
                  }}
                />
                <div className="lyx-wrap">
                  <small>{excerpt ? textPosition(excerpt) : '默认摘入整段，可在上方选中一段原文。'}</small>
                  {(excerpt || invalid.has(focus)) && (
                    <Button onClick={() => revise({ excerpt: undefined })}>使用整段</Button>
                  )}
                </div>
                {excerpt && <blockquote>{item.text.slice(excerpt.start, excerpt.end)}</blockquote>}
              </>
            ) : item.figure ? (
              <img src={item.figure.data} alt={item.caption || '所选图片'} />
            ) : item.grid && plot ? (
              <PlotFields item={item} plot={plot} change={(plot) => revise({ plot })} />
            ) : (
              <p>{item.text}</p>
            )}
          </div>
        )}
        {markers && (
          <>
            <label className="lyx-check">
              <input type="checkbox" checked={include} onChange={(e) => attach(e.target.checked)} />
              附上所选段落使用的题录与脚注
            </label>
            <small>
              引文按作者年份排出，缺失或撤稿条目保留原标记。脚注及网址可能含私人信息，请核对下列内容后再公开。
            </small>
            {!include && (
              <small>当前保留脚注标记，不附脚注正文及文献列表。需要出处说明时请勾选上方选项。</small>
            )}
            {include && !!ready.result?.references.length && (
              <details className="lyx-details" open>
                <summary>将加入的注释与文献</summary>
                {ready.result.references.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </details>
            )}
          </>
        )}
        {ready.result?.notices.map((s) => (
          <p className="lydf-warn" key={s}>
            {s}
          </p>
        ))}
        {!!parts.messages.length && (
          <details className="lyx-details">
            <summary>提取提示</summary>
            {parts.messages.slice(0, 20).map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </details>
        )}
      </div>
    </Dialog>
  )
}
