import { useMemo, useState } from 'react'
import {
  ChartScatter,
  ChevronRight,
  ClipboardList,
  FileCode2,
  FlaskConical,
  GitCompareArrows,
  ListFilter,
  Play,
  UsersRound,
} from 'lucide-react'
import { Modal } from '../../ui/primitives'
import { blank, type Project } from '../projects'
import type { Dataset } from '../data'
import { schoolExample } from '../survey/model'
import {
  classroom,
  codeFor,
  columns,
  inspect,
  isMeasurementExample,
  methods,
  settings,
  type Fields,
  type Method,
} from './analysis'

const icons = { welch: UsersRound, paired: GitCompareArrows, regression: ChartScatter, clean: ListFilter }
export type Launch = (project: Project, run: boolean) => void
type Props = { project: Project; close: () => void; start: Launch; survey?: (data: Dataset) => void }

export function Builder({ project, close, start, survey }: Props) {
  const example = useMemo(classroom, [])
  const tables = project.tables.some((row) => row.name === example.name && row.csv === example.csv)
    ? project.tables
    : [...project.tables, example]
  const defaultTable = project.tables.findIndex((item) => item.name === project.primary)
  const [tableIndex, selectTable] = useState(Math.max(0, defaultTable))
  const [kind, select] = useState<Method>('welch')
  const data = tables[tableIndex]
  const isDemo = useMemo(() => isMeasurementExample(data) || schoolExample(data), [data])
  const info = useMemo(() => columns(data), [data])
  const [values, set] = useState<Fields>(() => info.defaults(kind))
  const { rows, fields, numericColumns } = info
  const { x, y, group, id, first, second } = values
  const choices = useMemo(() => info.choices(group), [group, info])
  const clean = kind === 'clean'
  const sample = useMemo(() => inspect(kind, info, values), [kind, info, values])
  const config = settings(kind, values)
  const code = codeFor(kind, data.name, config)
  function patch(patch: Partial<Fields>) {
    set((previous) => ({ ...previous, ...patch }))
  }
  function choose(key: keyof Fields, caption: string, options: string[], optional = false) {
    const selected = String(values[key])
    return (
      <label className="field">
        <span>{caption}</span>
        <select
          value={selected}
          data-variable={key}
          onChange={(e) => {
            const value = e.currentTarget.value
            if (key === 'group') {
              const groups = info.choices(value)
              patch({ group: value, first: groups[0] ?? '', second: groups[1] ?? '' })
            } else patch({ [key]: value })
          }}
        >
          {optional ? (
            <option value="">不校验编号</option>
          ) : !options.includes(selected) ? (
            <option value="">请选择字段</option>
          ) : null}
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const selected = clean
    ? fields.slice(0, 4)
    : [id, ...(kind === 'welch' ? [group, y] : [x, y])].filter(Boolean)
  function submit(run: boolean) {
    if (sample.error) return
    const created = blank(methods[kind].name + ' · ' + data.name.slice(0, -4), code, [data])
    start(created, run)
  }
  return (
    <Modal
      title="科研分析"
      hint="选择研究设计，核对变量与方向，再运行可复核的本机分析。"
      close={close}
      extra="lyp-modal lyp-builder"
      wide
      foot={
        <>
          <button className="btn" disabled={!!sample.error} onClick={() => submit(false)}>
            <FileCode2 size={15} />
            只建脚本
          </button>
          <button
            className="btn primary"
            disabled={!!sample.error}
            onClick={() => submit(true)}
            data-research-run=""
          >
            <Play size={15} />
            运行分析
          </button>
        </>
      }
    >
      <div className="lyp-research-options">
        <label className="field">
          <span>数据来源</span>
          <select
            value={tableIndex}
            onChange={(event) => {
              const next = Number(event.target.value)
              selectTable(next)
              set(columns(tables[next]).defaults(kind))
            }}
          >
            {tables.map((item, i) => (
              <option key={i} value={i}>
                {item.name} · {item.rows} 行
              </option>
            ))}
          </select>
        </label>
        {isDemo && (
          <p className="lyp-method-note">
            <FlaskConical size={15} />
            {data.rows} 行合成数据，仅供练习。正式分析请选择自己的表格。
          </p>
        )}
        {survey && (
          <button type="button" className="lyq-research-entry" onClick={() => survey(data)}>
            <ClipboardList size={16} />
            问卷分析
            <small>量表计分、Cronbach α 与交叉表</small>
            <ChevronRight size={15} />
          </button>
        )}
        <div className="lyp-method-picker">
          {(Object.keys(methods) as Method[]).map((method) => {
            const Icon = icons[method]
            return (
              <button
                key={method}
                aria-pressed={kind === method}
                data-research-method={method}
                onClick={() => {
                  select(method)
                  set(info.defaults(method))
                }}
              >
                <Icon size={16} />
                {methods[method].name}
              </button>
            )
          })}
        </div>
        <div className="lyp-method-note">{methods[kind].summary}</div>
        {clean ? (
          <div className="lyp-clean-rules">
            <label>
              <input
                type="checkbox"
                checked={values.trim}
                onChange={(e) => patch({ trim: e.target.checked })}
              />
              移除文字前后的空白
            </label>
            <label className="field">
              <span>视为空白的标记（选填）</span>
              <input
                value={values.markers}
                maxLength={300}
                placeholder="例如 NA, N/A, 未填"
                onChange={(e) => patch({ markers: e.target.value })}
              />
              <small>用逗号分隔，按原文精确匹配。不要用有效的 0 作为缺失标记。</small>
            </label>
            <label>
              <input
                type="checkbox"
                checked={values.dropBlank}
                onChange={(e) => patch({ dropBlank: e.target.checked })}
              />
              跳过整行空白
            </label>
            <label>
              <input
                type="checkbox"
                checked={values.dropDuplicates}
                onChange={(e) => patch({ dropDuplicates: e.target.checked })}
              />
              合并整行完全相同的记录，只保留第一条
            </label>
            {values.dropDuplicates && (
              <p className="lyp-method-note">
                请先确认这些行确为重复录入。不同对象的有效观察也可能完全相同。
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="lyp-research-pair">
              {kind === 'welch'
                ? choose('group', '分组列', fields)
                : choose('x', kind === 'paired' ? '前测列' : '解释变量 X', numericColumns)}
              {choose(
                'y',
                kind === 'paired' ? '后测列' : kind === 'welch' ? '比较的数值列' : '结果变量 Y',
                numericColumns,
              )}
            </div>
            {kind === 'welch' && (
              <div className="lyp-research-pair">
                {choose('first', '组 A（被减数）', choices)}
                {choose('second', '组 B（减数）', choices)}
              </div>
            )}
            <div className="lyp-research-pair">
              {choose('id', '对象编号（选填）', fields, true)}
              <label className="field">
                <span>双侧置信水平</span>
                <select
                  value={values.confidence}
                  onChange={(event) => patch({ confidence: Number(event.target.value) })}
                >
                  {[90, 95, 99].map((n) => (
                    <option key={n} value={n}>
                      {n}%
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="lyp-research-assumption">
              {kind === 'paired'
                ? '同一行须为同一对象，各对象相互独立。差值为后测减前测，缺任一项即排除整对。'
                : kind === 'welch'
                  ? '每行须为独立观察。同一对象重复出现时请改用配对或重复测量方法。未选组别不参与分析。'
                  : '假设关系近似线性、各行独立。先核对是否有聚类或重复测量。残差图和逐行诊断会随结果生成。'}
            </p>
            {kind === 'welch' && choices.length === 300 && (
              <small>分组值较多，只列出前 300 个。请检查是否选成了编号列。</small>
            )}
          </>
        )}
        {sample.error ? (
          <div className="alert-panel" role="alert">
            {sample.error}
          </div>
        ) : (
          <div className="lyp-analysis-preview">
            <div>
              <strong>
                {clean
                  ? '预览源表'
                  : kind === 'welch'
                    ? first + ' − ' + second
                    : kind === 'paired'
                      ? y + ' − ' + x
                      : x + ' → ' + y}
              </strong>
              <small>
                {clean
                  ? '共 ' + rows.length + ' 行'
                  : kind === 'welch'
                    ? '组 A ' + sample.a + ' 行 · 组 B ' + sample.b + ' 行'
                    : '预计纳入 ' + sample.used + ' 行'}
                {!clean && ' · 排除 ' + (rows.length - sample.used) + ' 行'}
              </small>
            </div>
            <div className="lyp-grid">
              <table>
                <thead>
                  <tr>
                    {selected.map((field, i) => (
                      <th key={i}>{field}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 3).map((row, index) => (
                    <tr key={index}>
                      {selected.map((field, i) => (
                        <td key={i}>{row[fields.indexOf(field)] || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <small>仅预览前 3 行。初筛数量供参考，排除记录以实际运行结果为准。</small>
          </div>
        )}
        <details>
          <summary>核对生成的 Python 脚本</summary>
          <pre className="lyp-code-sample">{code}</pre>
        </details>
        <p className="lyp-research-assumption">
          将在本机创建一个只含所选数据表的项目。原始脚本和数据保持不变。
        </p>
      </div>
    </Modal>
  )
}
