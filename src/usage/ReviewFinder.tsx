import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { Field, Modal } from '../ui/primitives'
import { dateKey } from '../planner/dates'
import { groupBy, options } from './review-stats'
import { numberText as n } from './review-format'
import type { Observation } from './review-billing'

type Selection = { model: string; group: string; project: string; task: string }
export function ReviewFinder({
  rows,
  initial,
  close,
  choose,
}: {
  rows: Observation[]
  initial: Pick<Selection, 'project' | 'task'>
  close: () => void
  choose: (selection: Selection) => void
}) {
  const [project, select] = useState(initial.project)
  const [task, focus] = useState(initial.task)
  const [term, search] = useState('')
  const [limit, more] = useState(30)
  const projects = useMemo(() => options(rows, 'project'), [rows])
  const tasks = useMemo(() => options(rows, 'task'), [rows])
  const choices = useMemo(() => {
    const key = term.trim().toLowerCase()
    const subset = rows.filter(
      (row) =>
        (!project || row.project === project) &&
        (!task || row.task === task) &&
        (!key || row.model.toLowerCase().includes(key) || row.group.toLowerCase().includes(key)),
    )
    return Array.from(
      groupBy(subset, (row) => JSON.stringify([row.model, row.group])),
      ([key, list]) => {
        const { model, group, at } = list[0]
        const days = new Set(list.map((row) => dateKey(new Date(row.at)))).size
        return { key, model, group, count: list.length, days, at }
      },
    ).sort((a, b) => b.count - a.count || b.at - a.at)
  }, [rows, term, project, task])
  return (
    <Modal
      title="按项目找方案"
      close={close}
      wide
      extra="ly-rv-dialog"
      hint="在本期全部模型中按历史使用次数查找。点一项只更新复盘筛选。"
    >
      <div className="ly-rv-find-filters">
        <Field label="项目范围">
          <select
            aria-label="查找方案的项目"
            value={project}
            onChange={(e) => {
              select(e.target.value)
              more(30)
            }}
          >
            <option value="">全部项目</option>
            {projects.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label} · {n(item.count)} 条
              </option>
            ))}
          </select>
        </Field>
        <Field label="任务类型">
          <select
            aria-label="查找方案的任务"
            value={task}
            onChange={(e) => {
              focus(e.target.value)
              more(30)
            }}
          >
            <option value="">全部任务</option>
            {tasks.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label} · {n(item.count)} 条
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="search-box">
        <Search size={15} />
        <input
          type="search"
          value={term}
          aria-label="查找历史模型或分组"
          placeholder="输入模型或分组名"
          onChange={(e) => {
            search(e.target.value)
            more(30)
          }}
        />
      </label>
      <div className="ly-rv-history">
        {choices.slice(0, limit).map((item) => (
          <button
            type="button"
            className="ly-rv-record"
            key={item.key}
            onClick={() => choose({ model: item.model, group: item.group, project, task })}
          >
            <span>
              <b>{item.model}</b>
              <small>{item.group}</small>
            </span>
            <span>
              <b>
                {n(item.count)} 条 · {n(item.days)} 天
              </b>
              <small>最近 {dateKey(new Date(item.at))}</small>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
        {!choices.length && <p className="footnote">没有匹配的已核实答复，请换个关键词或范围。</p>}
      </div>
      {choices.length > limit && (
        <button className="text-btn" onClick={() => more(limit + 30)}>
          显示更多历史组合
        </button>
      )}
    </Modal>
  )
}
