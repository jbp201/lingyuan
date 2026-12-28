import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { SceneEditor } from './editor'
import {
  footprint,
  spacing,
  initialPattern,
  place,
  repeat,
  targets,
  type Contact,
  type Pattern,
} from './placement'
import type { Part } from './scene'
import { Miniature } from './Miniature'
import { Options, Quantity } from './Inputs'

const axes = [
  ['x', 'X 轴'],
  ['y', 'Y 轴'],
  ['z', 'Z 轴'],
] as const
const planes = [
  ['xz', '地面 XZ'],
  ['xy', '正面 XY'],
  ['yz', '侧面 YZ'],
] as const
const anchors = [
  ['min', '最小边'],
  ['center', '中心'],
  ['max', '最大边'],
] as const
const positions = [
  ['上方', 'y', true],
  ['下方', 'y', false],
  ['左侧', 'x', false],
  ['右侧', 'x', true],
  ['前侧', 'z', true],
  ['后侧', 'z', false],
] as const
export type Arrangement = 'array' | 'contact'
function RepeatForm({
  pattern: p,
  update,
  automatic,
  auto,
}: {
  pattern: Pattern
  update: (value: Partial<Pattern>) => void
  automatic: boolean
  auto: (v: boolean) => void
}) {
  const ring = p.kind === 'ring',
    grid = p.kind === 'grid'
  return (
    <>
      <Options
        name="阵列方式"
        value={p.kind}
        choices={[
          ['line', '线性'],
          ['grid', '矩形'],
          ['ring', '圆弧 / 螺旋'],
        ]}
        choose={(kind) => update({ kind })}
      />
      {p.kind === 'line' ? (
        <Options name="延伸方向" choices={axes} value={p.axis} choose={(axis) => update({ axis })} />
      ) : (
        <Options name="阵列平面" choices={planes} value={p.plane} choose={(plane) => update({ plane })} />
      )}
      <div className="lyg-form-row">
        <Quantity
          label={grid ? '列数' : '数量（含原件）'}
          min={2}
          max={128}
          step={1}
          value={p.count}
          change={(count) => update({ count })}
        />
        {grid && (
          <Quantity
            label="行数"
            min={2}
            max={64}
            step={1}
            value={p.rows}
            change={(rows) => update({ rows })}
          />
        )}
        {ring && (
          <Quantity
            label="半径"
            min={0.001}
            max={10000}
            value={p.radius}
            change={(radius) => update({ radius })}
          />
        )}
      </div>
      <div className="lyg-form-row">
        {ring ? (
          <>
            <Quantity
              label="起始角 °"
              min={-360}
              max={360}
              step={5}
              value={p.first}
              change={(first) => update({ first })}
            />
            <Quantity
              label="扫过角 °"
              min={-1440}
              max={1440}
              step={5}
              value={p.arc}
              change={(arc) => update({ arc })}
            />
            <Quantity
              label="每份升高"
              min={-10000}
              max={10000}
              value={p.rise}
              change={(rise) => update({ rise })}
            />
          </>
        ) : (
          <>
            <Quantity
              label={grid ? '列间距' : '中心间距'}
              min={-10000}
              max={10000}
              value={p.step}
              change={(step) => update({ step })}
            />
            {grid && (
              <Quantity
                label="行间距"
                min={-10000}
                max={10000}
                value={p.pitch}
                change={(pitch) => update({ pitch })}
              />
            )}
          </>
        )}
      </div>
      <label className="lyg-toggle">
        按部件尺寸估算间距
        <input type="checkbox" checked={automatic} onChange={(e) => auto(e.target.checked)} />
      </label>
      {ring && (
        <label className="lyg-toggle">
          沿圆弧旋转朝向
          <input
            type="checkbox"
            checked={p.follow}
            onChange={(e) => update({ follow: e.target.checked })}
          />
        </label>
      )}
      <label className="lyg-toggle">
        原件和副本合为一组
        <input type="checkbox" checked={p.group} onChange={(e) => update({ group: e.target.checked })} />
      </label>
      <p className="lyg-note">
        {ring
          ? '原件保持原位，起始角调整圆心方向。圈数超过一圈时请设置升高，避免重叠。'
          : '沿父级坐标轴排列。间距以部件原点为准，负值反向排列。'}
      </p>
    </>
  )
}

function ContactForm({
  contact: c,
  available,
  update,
}: {
  contact: Contact
  available: Part[]
  update: (value: Partial<Contact>) => void
}) {
  return (
    <>
      <label className="field">
        <span>固定参照</span>
        <select value={c.target} onChange={(e) => update({ target: e.target.value })}>
          {available.map((part, i) => (
            <option key={part.id} value={part.id}>
              {i + 1} · {part.name} {part.kind === 'group' ? '（组）' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="lyg-contact-presets">
        {positions.map(([name, axis, above]) => (
          <button
            type="button"
            className="btn sm"
            key={name}
            onClick={() =>
              update({
                axis,
                self: above ? 'min' : 'max',
                other: above ? 'max' : 'min',
                gap: 0,
                centered: true,
              })
            }
          >
            贴到{name}
          </button>
        ))}
      </div>
      <Options name="世界轴" value={c.axis} choices={axes} choose={(axis) => update({ axis })} />
      <div className="lyg-form-row">
        {(
          [
            ['self', '本件定位'],
            ['other', '参照定位'],
          ] as const
        ).map(([key, label]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <select
              value={c[key]}
              onChange={(e) => {
                const value = anchors.find(([v]) => v === e.target.value)?.[0]
                if (value) update({ [key]: value })
              }}
            >
              {anchors.map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <Quantity
          label={'偏移 ' + c.axis.toUpperCase()}
          min={-1e5}
          max={1e5}
          value={c.gap}
          change={(gap) => update({ gap })}
        />
      </div>
      <label className="lyg-toggle">
        其余两轴居中
        <input
          type="checkbox"
          checked={c.centered}
          onChange={(e) => update({ centered: e.target.checked })}
        />
      </label>
      <p className="lyg-note">以实际顶点的世界坐标边界定位。偏移正值沿轴正向。曲面或斜面请再检查接缝。</p>
    </>
  )
}

export function ArrangeDialog({
  editor,
  item,
  kind,
  close,
}: {
  editor: SceneEditor
  item: Part
  kind: Arrangement
  close: () => void
}) {
  const [original] = useState(editor.scene)
  const [available] = useState(() => targets(original, item))
  const [bounds] = useState(() => footprint(original, item, editor.imports))
  const [pattern, setPattern] = useState(() => spacing(initialPattern(item), bounds))
  const [automatic, auto] = useState(true)
  function updatePattern(change: Partial<Pattern>) {
    const manual = 'step' in change || 'pitch' in change || 'radius' in change
    if (manual) auto(false)
    const next = { ...pattern, ...change }
    setPattern(automatic && !manual ? spacing(next, bounds) : next)
  }
  const [contact, setContact] = useState<Contact>({
    target: available[0]?.id ?? '',
    axis: 'y',
    self: 'min',
    other: 'max',
    gap: 0,
    centered: true,
  })
  const [side, view] = useState<'iso' | 'front' | 'right' | 'top'>('iso')
  const [issue, fail] = useState('')
  const align = kind === 'contact'
  const result = useMemo(() => {
    try {
      const layout = align
        ? place(original, editor.imports, item, contact)
        : repeat(original, item, pattern)
      return { layout }
    } catch (e) {
      return { error: e instanceof Error ? e.message : '请检查排列参数。' }
    }
  }, [align, contact, editor.imports, item, original, pattern])
  function accept() {
    if (!result.layout) return
    if (original.parts !== editor.scene.parts) return fail('场景内容已更新，请重新打开排列工具。')
    editor.arrange(result.layout)
    close()
  }
  return (
    <Modal
      title={align ? '精准贴合' : '复制阵列'}
      wide
      extra="lyg-modal lyg-model-dialog"
      close={close}
      hint={
        item.name +
        ' · ' +
        (align ? '只移动当前对象，保留旋转和缩放。' : '子图层随原件一起复制，可一次撤销。')
      }
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={accept}
            data-arrange-apply=""
            disabled={!result.layout || !!issue}
          >
            <Check size={16} />
            {align ? '应用贴合' : '创建阵列'}
          </button>
        </>
      }
    >
      <div className="lyg-model-split">
        <div>
          {result.layout ? (
            <Miniature scene={result.layout.preview} imports={editor.imports} side={side} />
          ) : (
            <div className="lyg-miniature">
              <p role="alert">{result.error}</p>
            </div>
          )}
          <Options
            name="预览方向"
            choices={[
              ['iso', '轴测'],
              ['front', '正面'],
              ['right', '右面'],
              ['top', '顶面'],
            ]}
            value={side}
            choose={view}
          />
          <p className="lyg-note">{issue || result.layout?.summary}</p>
        </div>
        <div>
          {align ? (
            <ContactForm
              available={available}
              contact={contact}
              update={(change) => setContact({ ...contact, ...change })}
            />
          ) : (
            <RepeatForm
              pattern={pattern}
              update={updatePattern}
              automatic={automatic}
              auto={(value) => {
                auto(value)
                if (value) setPattern(spacing(pattern, bounds))
              }}
            />
          )}
        </div>
      </div>
    </Modal>
  )
}
