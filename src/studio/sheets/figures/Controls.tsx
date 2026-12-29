import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChartColumn,
  ChartBar,
  ChartLine,
  ChartScatter,
  Plus,
  Trash2,
} from 'lucide-react'
import { Button } from '../../shared'
import { rangeName, type Range } from '../ranges'
import {
  labels,
  maxSeries,
  modes,
  type AxisRules,
  type Columns,
  type Field,
  type Kind,
  type Presentation,
  type Rules,
} from './model'
import type { Resolution } from './files'
import { rowField } from './source'

const icons = { line: ChartLine, columns: ChartColumn, bars: ChartBar, scatter: ChartScatter }
export function KindPicker({ value, choose }: { value: Kind; choose: (kind: Kind) => void }) {
  return (
    <div className="lyfig-kinds" role="group" aria-label="图表类型">
      {(Object.keys(labels) as Kind[]).map((kind) => {
        const Icon = icons[kind]
        return (
          <button key={kind} type="button" onClick={() => choose(kind)} aria-pressed={kind === value}>
            <Icon size={17} />
            {labels[kind]}
          </button>
        )
      })}
    </div>
  )
}
function fieldLabel(f: Field) {
  return f.letter ? f.letter + ' · ' + f.name : f.name
}
export function FieldPicker({
  selection,
  used,
  range,
  setRange,
  apply,
  fields,
  select,
  rules,
  patch,
  parseText,
  parse,
}: {
  selection?: Range
  used: Range
  range: string
  setRange: (v: string) => void
  apply: (v: string, header?: boolean) => void
  fields: Columns
  select: (next: Columns) => void
  rules: Rules
  patch: (value: Partial<Rules>) => void
  parseText: boolean
  parse: (value: boolean) => void
}) {
  const [add, setAdd] = useState(false)
  const { category, metrics } = fields
  const all = fields.fields
  const options = all.filter((f) => f.col !== category && !metrics.includes(f.col))
  const inUse = new Set(Object.values(fields.spread))
  const available = options.filter((f) => !inUse.has(f.col))
  const withErrors = metrics.some((col) => fields.spread[col] !== undefined)
  function categoryChanged(col: number) {
    const rest = metrics.filter((c) => c !== col)
    if (!rest.length) {
      const replacement = all.find((f) => f.col !== col)
      if (replacement) rest.push(replacement.col)
    }
    select({ ...fields, category: col, metrics: rest })
    patch({ x: { ...rules.x, title: '', unit: '', unitMode: 'auto', interpretation: 'auto' } })
  }
  function move(from: number, to: number) {
    const next = metrics.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    select({ ...fields, metrics: next })
  }
  return (
    <>
      <div className="lyfig-between">
        <b>工作表区域</b>
        <span className="lyfig-inline">
          {selection && (
            <button type="button" className="lyfig-link" onClick={() => apply(rangeName(selection))}>
              原选区
            </button>
          )}
          <button type="button" className="lyfig-link" onClick={() => apply(rangeName(used))}>
            有效区域
          </button>
        </span>
      </div>
      <div className="lyfig-inline">
        <input
          className="lyfig-input lyfig-area"
          placeholder="A1:D12"
          aria-label="制图区域"
          value={range}
          maxLength={28}
          onChange={(e) => setRange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply(range)
            }
          }}
        />
        <Button tone="outline" onClick={() => apply(range)}>
          应用区域
        </Button>
      </div>
      <label className="lyfig-check">
        <input type="checkbox" checked={fields.header} onChange={(e) => apply(range, e.target.checked)} />
        首行是列名
      </label>
      <label className="lyfig-field">
        {rules.kind === 'scatter' ? '横坐标列（数值 X）' : '类别列（按原表行序）'}
        <select
          value={category}
          onChange={(e) => categoryChanged(Number(e.target.value))}
          aria-label="类别或横坐标列"
        >
          {[rowField, ...all].map((f) => (
            <option
              key={f.col}
              value={f.col}
              disabled={inUse.has(f.col) || (f.col >= 0 && all.length === 1)}
            >
              {fieldLabel(f)}
            </option>
          ))}
        </select>
      </label>
      <div className="lyfig-between">
        <b>
          数值系列 · {metrics.length} / {maxSeries}
        </b>
        <button
          className="lyfig-link"
          type="button"
          disabled={!available.length || metrics.length >= maxSeries}
          onClick={() => setAdd(!add)}
        >
          <Plus size={14} />
          加系列
        </button>
      </div>
      {(add || !metrics.length) && available.length > 0 && metrics.length < maxSeries && (
        <select
          className="lyfig-input"
          value=""
          aria-label="添加数值系列"
          onChange={(e) => {
            if (!e.target.value) return
            select({ ...fields, metrics: [...metrics, Number(e.target.value)] })
            setAdd(false)
          }}
        >
          <option value="">选择要加入的列</option>
          {available.map((f) => (
            <option key={f.col} value={f.col}>
              {fieldLabel(f)}
            </option>
          ))}
        </select>
      )}
      <div className="lyfig-series">
        {metrics.map((col, i) => {
          const field = all.find((f) => f.col === col)!
          return (
            <div key={col}>
              <div className="lyfig-inline">
                <select
                  className="lyfig-input"
                  aria-label={'第 ' + (i + 1) + ' 个系列的列'}
                  value={col}
                  onChange={(e) => {
                    const next = metrics.slice()
                    next[i] = Number(e.target.value)
                    select({ ...fields, metrics: next })
                  }}
                >
                  {all
                    .filter((f) => f.col === col || available.some((item) => item.col === f.col))
                    .map((f) => (
                      <option key={f.col} value={f.col}>
                        {fieldLabel(f)}
                      </option>
                    ))}
                </select>
                {metrics.length > 1 && (
                  <Button
                    icon={i === 0 ? ArrowDown : ArrowUp}
                    label={(i === 0 ? '下移' : '上移') + '系列 ' + field.letter}
                    onClick={() => move(i, i === 0 ? 1 : i - 1)}
                  />
                )}
                <Button
                  icon={Trash2}
                  label={'移除系列 ' + field.letter}
                  onClick={() => select({ ...fields, metrics: metrics.filter((c) => c !== col) })}
                />
              </div>
              <input
                className="lyfig-input"
                aria-label={field.letter + ' 列图例名称'}
                placeholder={'图例 · ' + field.label}
                value={rules.names[col] ?? ''}
                maxLength={90}
                onChange={(e) => patch({ names: { ...rules.names, [col]: e.target.value } })}
              />
              {!!options.length && (
                <details className="lyfig-spread">
                  <summary>
                    误差线
                    {fields.spread[col] !== undefined
                      ? ' · ' + all.find((f) => f.col === fields.spread[col])?.letter + ' 列'
                      : '（可选）'}
                  </summary>
                  <select
                    aria-label={field.letter + ' 列误差来源'}
                    value={fields.spread[col] ?? ''}
                    onChange={(e) => {
                      const spread = { ...fields.spread }
                      if (!e.target.value) delete spread[col]
                      else spread[col] = Number(e.target.value)
                      select({ ...fields, spread })
                    }}
                  >
                    <option value="">无误差线</option>
                    {options.map((f) => (
                      <option key={f.col} value={f.col}>
                        {fieldLabel(f)}
                      </option>
                    ))}
                  </select>
                </details>
              )}
            </div>
          )
        })}
      </div>
      {withErrors && (
        <div className="lyfig-measure">
          <label className="lyfig-field">
            误差度量名称（必填）
            <input
              aria-label="误差度量名称"
              value={rules.measure}
              placeholder="如标准差、标准误"
              maxLength={40}
              onChange={(e) => patch({ measure: e.target.value })}
            />
          </label>
          <label className="lyfig-field">
            百分比图的普通误差数字
            <select
              value={rules.spreadScale}
              aria-label="百分比误差口径"
              onChange={(e) => patch({ spreadScale: e.target.value as Rules['spreadScale'] })}
            >
              <option value="ask">有普通数时需确认</option>
              <option value="points">2 表示 2 个百分点</option>
              <option value="fraction">0.02 表示 2 个百分点</option>
            </select>
          </label>
          <p className="lyfig-muted">
            用所选列的非负绝对误差对称绘制。度量名称写入图注。不会推算标准差、置信区间或相对误差。
          </p>
        </div>
      )}
      <div className="lyfig-sub">读数口径</div>
      {rules.kind === 'scatter' && <Percent label="横轴" axis={rules.x} update={(x) => patch({ x })} />}
      <Percent label="数值轴" axis={rules.y} update={(y) => patch({ y })} />
      <p className="lyfig-muted">
        直接读取公式计算值。已带百分比格式的数字只换算一次。未注明单位的列请自行核实量纲。
      </p>
      <label className="lyfig-check">
        <input
          type="checkbox"
          checked={rules.excluded}
          onChange={(e) => patch({ excluded: e.target.checked })}
        />
        排除合计、小计和透视汇总行
      </label>
      <label className="lyfig-check">
        <input
          type="checkbox"
          checked={rules.completeOnly}
          onChange={(e) => patch({ completeOnly: e.target.checked })}
        />
        任一系列缺值时，排除整行
      </label>
      <label className="lyfig-check">
        <input type="checkbox" checked={parseText} onChange={(e) => parse(e.target.checked)} />
        尝试读取数字文本和千分位
      </label>
      <p className="lyfig-muted">
        空缺不当成 0。折线默认断开，散点按系列分别配对。带前导零的文本编号不会自动转成数值。
      </p>
    </>
  )
}
function Percent({
  label,
  axis,
  update,
}: {
  label: string
  axis: AxisRules
  update: (v: AxisRules) => void
}) {
  return (
    <label className="lyfig-field">
      {label}数值口径
      <select
        value={axis.interpretation}
        aria-label={label + '数值口径'}
        onChange={(e) => update({ ...axis, interpretation: e.target.value as AxisRules['interpretation'] })}
      >
        {(Object.keys(modes) as AxisRules['interpretation'][]).map((key) => (
          <option key={key} value={key}>
            {modes[key]}
          </option>
        ))}
      </select>
    </label>
  )
}

function AxisFields({
  label,
  example,
  axis,
  update,
  category = false,
}: {
  label: string
  example: string
  axis: AxisRules
  update: (v: AxisRules) => void
  category?: boolean
}) {
  return (
    <div className="lyfig-axis">
      <label className="lyfig-field">
        {label}名称
        <input
          value={axis.title}
          maxLength={52}
          placeholder={example}
          onChange={(e) => update({ ...axis, title: e.target.value })}
        />
      </label>
      {!category && (
        <label className="lyfig-field">
          {label}单位
          <select
            value={axis.unitMode}
            onChange={(e) => update({ ...axis, unitMode: e.target.value as AxisRules['unitMode'] })}
          >
            <option value="auto">按原列</option>
            <option value="custom">填写单位</option>
            <option value="omit">不标单位</option>
          </select>
        </label>
      )}
      {!category && axis.unitMode === 'custom' && (
        <input
          className="lyfig-input"
          aria-label={'自填' + label + '单位'}
          value={axis.unit}
          maxLength={24}
          placeholder="只作标注，不换算"
          onChange={(e) => update({ ...axis, unit: e.target.value })}
        />
      )}
    </div>
  )
}
export function Appearance({
  style,
  apply,
  rules,
  patch,
  fields,
  dpi,
  changeDpi,
}: {
  style: Presentation
  apply: (value: Partial<Presentation>) => void
  rules: Rules
  patch: (value: Partial<Rules>) => void
  fields: Columns
  dpi: Resolution
  changeDpi: (v: Resolution) => void
}) {
  const category = fields.fields.find((f) => f.col === fields.category) ?? rowField
  const first = fields.fields.find((f) => f.col === fields.metrics[0])
  return (
    <>
      <label className="lyfig-field">
        图题
        <input
          value={style.title}
          maxLength={110}
          placeholder="留空时不绘制标题"
          onChange={(e) => apply({ title: e.target.value })}
        />
      </label>
      <AxisFields
        label={rules.kind === 'scatter' ? '横轴' : '类别轴'}
        example={category.name}
        axis={rules.x}
        category={rules.kind !== 'scatter'}
        update={(x) => patch({ x })}
      />
      <AxisFields
        label="数值轴"
        example={fields.metrics.length === 1 ? first?.label || '数值' : '数值'}
        axis={rules.y}
        update={(y) => patch({ y })}
      />
      <div className="lyfig-pair">
        <label className="lyfig-field">
          图幅宽度
          <select
            aria-label="图幅宽度"
            value={style.paper}
            onChange={(e) => apply({ paper: Number(e.target.value) as Presentation['paper'] })}
          >
            <option value={85}>单栏 · 85 mm</option>
            <option value={135}>常用 · 135 mm</option>
            <option value={175}>通栏 · 175 mm</option>
          </select>
        </label>
        <label className="lyfig-field">
          基准字号
          <select
            aria-label="基准字号"
            value={style.typeSize}
            onChange={(e) => apply({ typeSize: Number(e.target.value) as Presentation['typeSize'] })}
          >
            {[8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {n} pt
              </option>
            ))}
          </select>
        </label>
        <label className="lyfig-field">
          印刷配色
          <select
            aria-label="印刷配色"
            value={style.style}
            onChange={(e) => apply({ style: e.target.value as Presentation['style'] })}
          >
            <option value="contrast">彩色与纹理</option>
            <option value="mono">黑白打印</option>
          </select>
        </label>
        <label className="lyfig-field">
          PNG 分辨率
          <select
            aria-label="PNG 分辨率"
            value={dpi}
            onChange={(e) => changeDpi(Number(e.target.value) as Resolution)}
          >
            <option value={300}>300 dpi</option>
            <option value={600}>600 dpi</option>
          </select>
        </label>
        <label className="lyfig-field">
          图例位置
          <select
            aria-label="图例位置"
            value={style.legend}
            onChange={(e) => apply({ legend: e.target.value as Presentation['legend'] })}
          >
            <option value="top">上方</option>
            <option value="bottom">下方</option>
            <option value="off" disabled={fields.metrics.length > 1}>
              隐藏单系列
            </option>
          </select>
        </label>
        {rules.kind !== 'scatter' && (
          <label className="lyfig-field">
            类别刻度
            <select
              aria-label="类别刻度"
              value={style.categoryLabels}
              onChange={(e) => apply({ categoryLabels: e.target.value as Presentation['categoryLabels'] })}
            >
              <option value="auto">自动换行</option>
              <option value="full">完整显示</option>
              <option value="rows">原表行号</option>
            </select>
          </label>
        )}
      </div>
      <label className="lyfig-check">
        <input type="checkbox" checked={style.grid} onChange={(e) => apply({ grid: e.target.checked })} />
        参考网格线
      </label>
      {rules.kind === 'line' && (
        <label className="lyfig-check">
          <input
            type="checkbox"
            checked={style.markers}
            onChange={(e) => apply({ markers: e.target.checked })}
          />
          标出折线上的数据点
        </label>
      )}
      <label className="lyfig-check">
        <input
          type="checkbox"
          checked={style.dataLabels}
          onChange={(e) => apply({ dataLabels: e.target.checked })}
        />
        在图中标出数值
      </label>
      {style.dataLabels && (
        <label className="lyfig-field">
          数值标签小数位
          <select
            aria-label="数值标签小数位"
            value={style.decimals}
            onChange={(e) => apply({ decimals: e.target.value as Presentation['decimals'] })}
          >
            <option value="auto">自动</option>
            {[0, 1, 2, 3, 4].map((d) => (
              <option key={d} value={d}>
                {d} 位
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="lyfig-pair">
        <label className="lyfig-field">
          数值轴下限
          <input
            value={style.minimum}
            placeholder="自动"
            maxLength={30}
            onChange={(e) => apply({ minimum: e.target.value })}
          />
        </label>
        <label className="lyfig-field">
          数值轴上限
          <input
            value={style.maximum}
            placeholder="自动"
            maxLength={30}
            onChange={(e) => apply({ maximum: e.target.value })}
          />
        </label>
      </div>
      {rules.kind === 'columns' || rules.kind === 'bars' ? (
        <p className="lyfig-muted">柱体始终从零点起算。</p>
      ) : (
        <label className="lyfig-check">
          <input type="checkbox" checked={style.zero} onChange={(e) => apply({ zero: e.target.checked })} />
          数值刻度包含零点
        </label>
      )}
      <label className="lyfig-field">
        图注
        <textarea
          rows={2}
          value={style.caption}
          maxLength={240}
          placeholder="可填数据口径或来源"
          onChange={(e) => apply({ caption: e.target.value })}
        />
      </label>
      <label className="lyfig-check">
        <input
          type="checkbox"
          checked={style.origin}
          onChange={(e) => apply({ origin: e.target.checked })}
        />
        图下注明工作表名称和区域
      </label>
      <p className="lyfig-muted">图题、图注、轴名和图例写入图片。百分比刻度显示 %，其他单位只是标签。</p>
    </>
  )
}
