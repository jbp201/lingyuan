import { useMemo, useRef, useState } from 'react'
import { ClipboardList, FileCode2, Play, Table2 } from 'lucide-react'
import { Modal } from '../../ui/primitives'
import { exampleData, readRows, type Dataset } from '../data'
import { blank, parseParams, type Project } from '../projects'
import { classroom, codeFor, surveyDefaults } from '../research/analysis'
import type { Launch } from '../research/Builder'
import {
  defaults,
  restoreSurvey,
  schoolExample,
  schoolSurvey,
  selectColumns,
  surveyFields,
  surveyMethods,
  surveyOptions,
  type Survey,
  type SurveyMethod,
} from './model'
import { inspectSurvey } from './inspect'
import { Items } from './Items'
import { Preview } from './Preview'
import './survey.css'

type Props = { project: Project; source?: Dataset; start: Launch; close: () => void }

function setup(project: Project, source?: Dataset) {
  const example = schoolSurvey()
  const tables = project.tables.filter((t) => !schoolExample(t))
  const first = source ?? project.tables.find((t) => t.name === project.primary)
  const selected =
    first && first.csv !== classroom().csv && first.csv !== exampleData().csv ? tables.indexOf(first) : -1
  const index = selected === -1 ? tables.length : selected
  const data = tables[index] ?? example
  let previous: { index: number; values: Survey; name: string } | undefined
  for (const table of project.tables) {
    const stored = surveyDefaults(project.code, table.name)
    if (!stored) continue
    const position = tables.indexOf(table)
    const origin = position < 0 ? example : table
    try {
      const params = { ...stored.params, ...parseParams(project.params) }
      const preset = restoreSurvey(origin, stored.kind, params)
      if (preset)
        previous = { index: position < 0 ? tables.length : position, values: preset, name: table.name }
    } catch {
      /* Invalid overrides stay in the original script. */
    }
    break
  }
  return {
    tables: [...tables, example],
    index,
    values: previous?.index === index ? previous.values : defaults(data),
    previous,
  }
}

export function SurveyBuilder({ project, source, start, close }: Props) {
  const [initial] = useState(() => setup(project, source))
  const [index, select] = useState(initial.index)
  const [v, set] = useState(initial.values)
  const preview = useRef<HTMLDivElement>(null)
  const bySheet = useRef(new Map<number, Survey>())
  const [applied, notify] = useState(false)
  const tables = initial.tables,
    data = tables[index]
  const example = index === tables.length - 1
  const rows = useMemo(() => readRows(data), [data])
  const selected = useMemo(() => new Set(v.kind === 'likert' ? v.items : [v.x, v.y]), [v])
  const report = useMemo(() => inspectSurvey(data.columns, rows, v), [data, rows, v])
  const ready = !report.issues.length
  const likert = v.kind === 'likert'
  const preset = initial.previous
  const repeat =
    !example && preset && preset.index !== index && preset.values.kind === v.kind ? preset : undefined
  const needed = repeat ? surveyFields({ ...repeat.values, id: '' }) : []
  const missing = needed.filter((name) => !data.columns.includes(name))
  const code = useMemo(() => (ready ? codeFor(v.kind, data.name, surveyOptions(v)) : ''), [v, ready, data])
  function change(patch: Partial<Survey>) {
    notify(false)
    set((current) => ({ ...current, ...patch }))
  }
  function choose(next: number) {
    bySheet.current.set(index, v)
    notify(false)
    select(next)
    const previous =
      bySheet.current.get(next) ?? (preset?.index === next ? preset.values : defaults(tables[next], v.kind))
    set({ ...previous, kind: v.kind })
  }
  function applyToSheet() {
    if (!repeat || missing.length) return
    const { items, reverse, low, high, markers, x, y } = repeat.values
    // Match exact column names only. Never copy respondent identifiers.
    change(likert ? { items, reverse, low, high, markers, id: '' } : { x, y, markers, id: '' })
    notify(true)
  }
  function submit(run: boolean) {
    if (!ready) return
    const subset = selectColumns(data, rows, surveyFields(v))
    const created = blank(
      (surveyMethods[v.kind].name + ' · ' + data.name.slice(0, -4)).slice(0, 80),
      code,
      [subset],
    )
    start(created, run)
  }
  function column(key: 'id' | 'x' | 'y', label: string) {
    return (
      <label className="field">
        <span>{label}</span>
        <select value={v[key]} aria-label={label} onChange={(e) => change({ [key]: e.target.value })}>
          <option value="">{key === 'id' ? '不校验编号' : '请选择分类列'}</option>
          {data.columns.map((name) => (
            <option
              key={name}
              value={name}
              disabled={
                key === 'id' ? selected.has(name) : name === v.id || name === v[key === 'x' ? 'y' : 'x']
              }
            >
              {name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <Modal
      title="问卷分析"
      close={close}
      wide
      extra="lyp-modal lyq-modal"
      hint="每行一份答卷。核对题目和纳入范围后，再运行本机 Python。"
      foot={
        <>
          <button
            className="text-btn lyq-check"
            type="button"
            onClick={() => {
              preview.current?.scrollIntoView({ block: 'nearest' })
              preview.current?.focus({ preventScroll: true })
            }}
          >
            {ready ? '纳入 ' + report.used + ' / ' + rows.length : '核对设置'}
          </button>
          <button className="btn" disabled={!ready} onClick={() => submit(false)}>
            <FileCode2 size={15} />
            只建脚本
          </button>
          <button className="btn primary" disabled={!ready} data-survey-run="" onClick={() => submit(true)}>
            <Play size={15} />
            运行分析
          </button>
        </>
      }
    >
      <div className="lyq-body">
        <div className="lyq-choose" role="group" aria-label="问卷分析方式">
          {(Object.keys(surveyMethods) as SurveyMethod[]).map((kind) => {
            const Icon = kind === 'likert' ? ClipboardList : Table2
            return (
              <button
                type="button"
                key={kind}
                aria-pressed={kind === v.kind}
                data-survey-mode={kind}
                onClick={() => change({ kind })}
              >
                <Icon size={16} />
                {surveyMethods[kind].label}
              </button>
            )
          })}
        </div>
        <label className="field">
          <span>数据来源</span>
          <select value={index} aria-label="问卷数据来源" onChange={(e) => choose(Number(e.target.value))}>
            {tables.map((t, i) => (
              <option key={i} value={i}>
                {i === tables.length - 1 ? '校园阅读空间满意度' : t.name} · {t.rows} 行
                {i === tables.length - 1 ? ' · 示例' : ''}
              </option>
            ))}
          </select>
        </label>
        {!example && data.name.length > 14 && <small className="lyq-source">当前表 · {data.name}</small>}
        {example ? (
          <small className="lyq-demo">
            合成问卷，仅用于试算。
            {likert ? '可更改计分方向并对照排除明细。' : '按来访时段与常用区域演练。'}
          </small>
        ) : (
          <div className="lyq-between">
            <small>
              {preset?.index === index && preset.values.kind === v.kind
                ? '沿用上次模板设置，可在新副本中调整。'
                : '请选择本次分析需要的字段。'}
            </small>
            <button type="button" className="text-btn" onClick={() => choose(tables.length - 1)}>
              试用合成问卷
            </button>
          </div>
        )}
        {repeat && (
          <details className="lyq-reuse">
            <summary>
              沿用上一份问卷的设置 · {needed.length - missing.length} / {needed.length} 列同名
            </summary>
            <small>
              来自《{repeat.name}》。套用后将替换{likert ? '所选题项、反向和分值范围' : '所选行列'}
              及缺失标记。请重新选择编号列并核实各题含义。
            </small>
            {missing.length ? (
              <p>
                未找到同名字段「{missing.slice(0, 5).join('」「')}」{missing.length > 5 ? '等' : ''}
                ，请手动选择。
              </p>
            ) : (
              <div className="lyq-between">
                <button type="button" className="btn sm" onClick={applyToSheet}>
                  套用同名字段
                </button>
                {applied && <small role="status">已套用，请核对样本和计分设置。</small>}
              </div>
            )}
          </details>
        )}
        <div className="lyq-panels">
          <div className="lyq-main">
            {likert ? (
              <Items key={index} values={v} fields={data.columns} rows={rows} change={change} />
            ) : (
              <>
                <strong>选择两道单选题</strong>
                <small>每人只进入一个格子。按文本区分大小写与前导零，每列至多 12 类。</small>
                {column('x', '行变量')}
                {column('y', '列变量')}
                <button
                  type="button"
                  className="text-btn"
                  disabled={!v.x || !v.y}
                  onClick={() => change({ x: v.y, y: v.x })}
                >
                  互换行列
                </button>
              </>
            )}
          </div>
          <div className="lyq-aside">
            <div className="lyq-coding">
              {column('id', '答卷编号（选填）')}
              <label className="field">
                <span>缺失标记（选填）</span>
                <input
                  value={v.markers}
                  aria-label="缺失标记"
                  maxLength={200}
                  placeholder="如 未填, NA"
                  onChange={(e) => change({ markers: e.target.value })}
                />
              </label>
            </div>
            <small>
              去除两端空白。缺失标记用逗号分隔，按文本精确匹配，任一
              {likert ? '题缺失、越界或非整数' : '变量缺失'}即排除整行。
              {v.id && '编号只在纳入行校验非空与唯一，随项目和复现包保存。'}
            </small>
            <div className="lyq-preview" data-survey-preview="" tabIndex={-1} ref={preview}>
              <strong>运行前核对</strong>
              <Preview
                key={index + '-' + v.kind}
                report={report}
                values={v}
                fields={data.columns}
                rows={rows}
              />
            </div>
            <p className="lyq-note">
              {likert
                ? '输出分布、总分、题均分和未标准化 Cronbach α。删题后 α 与修正项总相关使用同一批完整答卷，不能只凭系数决定删题。'
                : '输出计数、行百分比、预期频数、Pearson χ² 与 Cramér V。须核对观察独立性。多选题、配对数据和加权数据需另选方法。'}
            </p>
          </div>
        </div>
        {ready && (
          <details>
            <summary>核对生成的 Python 脚本</summary>
            <pre className="lyp-code-sample">{code}</pre>
          </details>
        )}
        <small>
          新项目只带入所选字段{v.id ? '和编号列' : ''}
          。保留原始脚本和工作表。日后若向新项目加表，复现包也会包含这些表。
        </small>
      </div>
    </Modal>
  )
}
