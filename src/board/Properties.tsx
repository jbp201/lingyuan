import { useState } from 'react'
import { ArrowLeftRight, Check, Trash2 } from 'lucide-react'
import type { BoardData, Choice, DiagramNode, Fill, Shape } from './contracts'
import { editNode, prune } from './actions'
import { clamp, fills, routes, shapes, units } from './model'
import { palettes } from './palette'
import { clean } from './parse'
import { Dialog, Options } from './ui'

interface Props {
  data: BoardData
  choice: Choice
  close: () => void
  commit: (next: BoardData) => void
  remove: () => void
}

function Colors({ data, tone, choose }: { data: BoardData; tone: number; choose: (tone: number) => void }) {
  return (
    <div className="field">
      <span>配色</span>
      <div className="lyb-colors">
        {palettes[data.theme].colors.map((fill, i) => (
          <button
            type="button"
            key={i}
            style={{ background: fill, color: data.theme === 'midnight' ? '#121927' : '#fff' }}
            aria-label={'颜色 ' + (i + 1)}
            aria-pressed={tone === i}
            onClick={() => choose(i)}
          >
            {tone === i && <Check size={17} />}
          </button>
        ))}
      </div>
    </div>
  )
}
function Footer({
  close,
  save,
  remove,
  disabled,
}: {
  close: () => void
  save: () => void
  remove: () => void
  disabled?: boolean
}) {
  return (
    <>
      <button className="icon-btn" aria-label="删除选中对象" title="删除选中对象" onClick={remove}>
        <Trash2 size={17} />
      </button>
      <button className="btn" onClick={close}>
        取消
      </button>
      <button className="btn primary" disabled={disabled} onClick={save}>
        应用
      </button>
    </>
  )
}

function EntryEditor({ data, choice, commit, close, remove }: Props) {
  const original = data.nodes.find((n) => n.id === choice.nodes[0])!
  const group = data.groups.find((g) => g.id === choice.group)
  const batch = choice.nodes.length > 1 || !!group
  const [label, rename] = useState(group?.label || original.label)
  const [detail, describe] = useState(original.detail)
  const [tone, color] = useState(group?.tone ?? original.tone)
  const [shape, reshape] = useState<Shape>(original.shape)
  const [fill, style] = useState<Fill>(original.fill)
  const [width, resize] = useState(original.width)
  const [changed, track] = useState<Partial<DiagramNode>>({})
  const [span, plan] = useState(original.span || { start: 1, duration: 1, progress: 0 })
  const [parent, move] = useState(original.group || '')
  const [origin, date] = useState(data.calendar.origin)
  const [unit, scale] = useState(data.calendar.unit)
  const gantt = data.layout === 'gantt'
  const valid = ((batch && !group) || !!clean(label)) && (!gantt || !!origin)
  const save = () => {
    if (!valid) return
    const next = batch
      ? prune({
          ...data,
          nodes: data.nodes.map((n) => (choice.nodes.includes(n.id) ? { ...n, ...changed } : n)),
          groups: data.groups.map((g) => (g.id === group?.id ? { ...g, label: clean(label), tone } : g)),
        })
      : editNode({ ...data, calendar: { origin, unit } }, original.id, {
          label: clean(label),
          detail: clean(detail),
          tone,
          shape,
          fill,
          width,
          group: parent || undefined,
          span: gantt ? span : original.span,
        })
    commit(next)
    close()
  }
  const number = (value: string, low: number, high: number) => clamp(Math.round(Number(value)), low, high)
  const title = group
    ? '编辑分组'
    : batch
      ? '批量设置 · ' + choice.nodes.length + ' 个节点'
      : gantt
        ? '编辑任务'
        : '编辑节点'
  return (
    <Dialog
      title={title}
      close={close}
      footer={<Footer save={save} close={close} remove={remove} disabled={!valid} />}
    >
      <div className="form-stack">
        {(!batch || group) && (
          <label className="field">
            <span>{group ? '分组名称' : gantt ? '任务名称' : '节点文字'}</span>
            <input
              data-first
              value={label}
              maxLength={group ? 64 : 120}
              onChange={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
              }}
            />
          </label>
        )}
        {!batch && (
          <label className="field">
            <span>补充说明</span>
            <textarea
              value={detail}
              placeholder={gantt ? '负责人或交付物' : '方法、指标或简短说明'}
              rows={2}
              maxLength={360}
              onChange={(e) => describe(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save()
              }}
            />
          </label>
        )}
        {gantt && !batch && (
          <>
            <div className="field-pair">
              <label className="field">
                <span>开始期</span>
                <input
                  type="number"
                  min={1}
                  max={104}
                  value={span.start}
                  onChange={(e) => {
                    const start = number(e.target.value, 1, 104)
                    plan({ ...span, start, duration: Math.min(105 - start, span.duration) })
                  }}
                />
              </label>
              <label className="field">
                <span>工期（{units[unit]}）</span>
                <input
                  type="number"
                  min={1}
                  max={105 - span.start}
                  value={span.duration}
                  onChange={(e) => plan({ ...span, duration: number(e.target.value, 1, 105 - span.start) })}
                />
              </label>
            </div>
            <label className="field">
              <span>完成进度 · {span.progress}%</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={span.progress}
                onChange={(e) => plan({ ...span, progress: Number(e.target.value) })}
              />
            </label>
            <div className="field-pair">
              <label className="field">
                <span>项目起始日</span>
                <input
                  type="date"
                  value={origin}
                  min="0001-01-01"
                  max="9999-12-31"
                  onChange={(e) => date(e.target.value)}
                />
              </label>
              <Options label="项目时间刻度" items={units} value={unit} choose={scale} />
            </div>
          </>
        )}
        <Colors
          data={data}
          tone={tone}
          choose={(tone) => {
            color(tone)
            track({ ...changed, tone })
          }}
        />
        {!gantt && (
          <>
            <div className="field-pair">
              <Options
                label="形状"
                value={shape}
                items={shapes}
                choose={(shape) => {
                  reshape(shape)
                  track({ ...changed, shape })
                }}
              />
              <Options
                label="填充"
                value={fill}
                items={fills}
                choose={(fill) => {
                  style(fill)
                  track({ ...changed, fill })
                }}
              />
            </div>
            <label className="field">
              <span>宽度 · {width} px</span>
              <input
                type="range"
                min={108}
                max={460}
                step={4}
                value={width}
                onChange={(e) => {
                  const width = Number(e.target.value)
                  resize(width)
                  track({ ...changed, width })
                }}
              />
            </label>
            {!batch && data.groups.length > 0 && (
              <label className="field">
                <span>所属分组</span>
                <select value={parent} onChange={(e) => move(e.target.value)}>
                  <option value="">无分组</option>
                  {data.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {batch && <p className="lyb-caption">仅将手动更改的样式应用到选中节点。</p>}
      </div>
    </Dialog>
  )
}

function EdgeEditor({ data, choice, commit, close, remove }: Props) {
  const [value, set] = useState(data.edges.find((e) => e.id === choice.edge)!)
  const save = () => {
    commit({
      ...data,
      edges: data.edges.map((e) => (e.id === value.id ? { ...value, label: clean(value.label) } : e)),
    })
    close()
  }
  const name = (id: string) => data.nodes.find((n) => n.id === id)?.label
  return (
    <Dialog title="编辑连线" close={close} footer={<Footer save={save} close={close} remove={remove} />}>
      <div className="form-stack">
        <div className="lyb-edge-info">
          <span>{name(value.from)}</span>
          <button
            className="icon-btn"
            aria-label="交换起终点"
            title="交换起终点"
            onClick={() => set({ ...value, from: value.to, to: value.from })}
          >
            <ArrowLeftRight size={16} />
          </button>
          <span>{name(value.to)}</span>
        </div>
        <label className="field">
          <span>关系标注</span>
          <input
            data-first
            placeholder="例如，通过、驳回、依赖…"
            value={value.label}
            maxLength={80}
            onChange={(e) => set({ ...value, label: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
            }}
          />
        </label>
        <div className="field-pair">
          <Options
            label="路径"
            items={routes}
            value={value.routing}
            choose={(routing) => set({ ...value, routing })}
          />
          <Options
            label="方向"
            items={{ end: '单向', none: '无箭头', both: '双向' }}
            value={value.arrow}
            choose={(arrow) => set({ ...value, arrow })}
          />
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={value.dashed}
            onChange={(e) => set({ ...value, dashed: e.target.checked })}
          />
          使用虚线
        </label>
      </div>
    </Dialog>
  )
}

export function Properties(props: Props) {
  if (props.choice.edge) return <EdgeEditor {...props} />
  return props.choice.nodes.length ? <EntryEditor {...props} /> : null
}
