import { useEffect, useRef, useState, type RefObject } from 'react'
import { Copy, Eye, EyeOff, Focus, Lock, LockOpen, RotateCcw, Trash2 } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { SceneEditor } from './editor'
import { branchFlag, descendants, shapes, type Finish, type Part, type Vec3 } from './scene'
import type { Stage } from './stage'
import { CurveEditor } from './CurveEditor'
import { ArrangeDialog, type Arrangement } from './ArrangeDialog'
import { SnapDialog, normalSnap } from './SnapDialog'

interface ScalarProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  change: (value: number) => void
}
function Scalar({ label, value, min, max, step, change }: ScalarProps) {
  const [draft, edit] = useState<string>()
  return (
    <input
      aria-label={label}
      title={String(value)}
      value={draft ?? Number(value.toFixed(4))}
      min={min}
      max={max}
      step={step}
      type="number"
      inputMode="decimal"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const raw = e.currentTarget.value
        edit(raw)
        const next = Number(raw)
        if (raw.trim() && Number.isFinite(next) && next >= min && next <= max) change(next)
      }}
      onBlur={(e) => {
        const raw = e.currentTarget.value.trim()
        const next = Number(raw)
        if (draft !== undefined && raw && Number.isFinite(next)) {
          const valid = Math.max(min, Math.min(max, next))
          if (valid !== value) change(valid)
        }
        edit(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

export function Triplet({
  name,
  value,
  change,
  preview,
  positive = false,
  step = 0.05,
}: {
  name: string
  value: Vec3
  change: (v: Vec3, dragged?: boolean) => void
  preview?: (v: Vec3) => void
  positive?: boolean
  step?: number
}) {
  const drag = useRef<{ id: number; x: number; origin: Vec3; next?: Vec3; restore: () => void } | null>(
    null,
  )
  const [shown, display] = useState<Vec3>()
  const min = positive ? 0.001 : -100000
  const max = positive ? 1000 : 100000
  useEffect(
    () => () => {
      drag.current?.restore()
    },
    [],
  )
  function finish(commit: boolean) {
    const gesture = drag.current
    if (!gesture) return
    drag.current = null
    display(undefined)
    if (!gesture.next) return
    gesture.restore()
    if (commit && gesture.next.some((n, i) => n !== gesture.origin[i])) change(gesture.next, true)
  }
  return (
    <div className="lyg-vector" data-scrub={!!preview}>
      <span>{name}</span>
      <div>
        {(['X', 'Y', 'Z'] as const).map((axis, i) => (
          <label key={axis}>
            <b
              title={preview ? '左右拖动调整 ' + name + axis + '，按住 Shift 精调' : undefined}
              onPointerDown={(event) => {
                if (!preview || event.button !== 0 || !event.isPrimary) return
                event.preventDefault()
                if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = {
                  id: event.pointerId,
                  x: event.clientX,
                  origin: value,
                  restore: () => preview(value),
                }
              }}
              onPointerMove={(event) => {
                const gesture = drag.current
                if (!gesture || gesture.id !== event.pointerId || !preview) return
                const dx = event.clientX - gesture.x
                if (Math.abs(dx) < 3 && !gesture.next) return
                const next: Vec3 = [...gesture.origin]
                const shift = (dx * step) / (event.shiftKey ? 50 : 5)
                next[i] = Math.min(max, Math.max(min, Number((next[i] + shift).toFixed(5))))
                gesture.next = next
                display(next)
                preview(next)
              }}
              onPointerUp={() => finish(true)}
              onPointerCancel={() => finish(false)}
              onLostPointerCapture={() => finish(false)}
              onClick={(event) => {
                if (preview) event.preventDefault()
              }}
            >
              {axis}
            </b>
            <Scalar
              label={name + axis}
              value={(shown ?? value)[i]}
              min={min}
              max={max}
              step={step}
              change={(next) => {
                const v: Vec3 = [...value]
                v[i] = next
                change(v)
              }}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

function Slider(props: ScalarProps) {
  const { label, value, min, max, step, change } = props
  return (
    <div className="lyg-slider">
      <span>{label}</span>
      <input
        aria-label={label}
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => change(Number(e.currentTarget.value))}
      />
      <Scalar {...props} />
    </div>
  )
}

function Tone({ name, value, change }: { name: string; value: string; change: (hex: string) => void }) {
  const [draft, edit] = useState<string>()
  return (
    <div className="lyg-tone">
      <span>{name}</span>
      <label style={{ background: value }}>
        <input aria-label={name} type="color" value={value} onChange={(e) => change(e.target.value)} />
      </label>
      <input
        aria-label={name + '色值'}
        value={draft ?? value.toUpperCase()}
        maxLength={7}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => {
          const hex = draft?.replace(/^#/, '')
          if (hex && /^[0-9a-f]{6}$/i.test(hex)) change('#' + hex)
          edit(undefined)
        }}
      />
    </div>
  )
}

export interface InspectorProps {
  editor: SceneEditor
  stage: RefObject<Stage | null>
  run: (action: () => unknown) => void
}
const surfaces = [
  ['瓷白', '#ece9df', 0.28, 0.02, 1],
  ['雾蓝', '#6a90ab', 0.48, 0.22, 1],
  ['水绿', '#41ac94', 0.34, 0.05, 1],
  ['金铜', '#d89a41', 0.28, 0.75, 1],
  ['赤陶', '#c86849', 0.8, 0.03, 1],
  ['墨黑', '#26313d', 0.45, 0.58, 1],
  ['银铝', '#ced5db', 0.23, 0.9, 1],
  ['透蓝', '#76c2eb', 0.09, 0.12, 0.42],
] as const

function FinishControls({
  item,
  apply,
}: {
  item: Part
  apply: (change: Partial<Part>, combine?: boolean) => void
}) {
  const paint = (change: Partial<Finish>) => apply({ ...change, originalMaterial: false })
  return (
    <div className="lyg-fields">
      <h3>材质</h3>
      <div className="lyg-swatches">
        {surfaces.map(([label, color, roughness, metalness, opacity]) => (
          <button
            key={label}
            title={label}
            aria-label={label}
            style={{ backgroundColor: color }}
            aria-pressed={!item.originalMaterial && item.color === color}
            onClick={() =>
              apply({ color, roughness, metalness, opacity, glow: 0, originalMaterial: false }, false)
            }
          />
        ))}
      </div>
      <Tone name="基色" value={item.color} change={(color) => paint({ color })} />
      <Slider
        label="粗糙度"
        min={0}
        max={1}
        step={0.01}
        value={item.roughness}
        change={(roughness) => paint({ roughness })}
      />
      <Slider
        label="金属度"
        min={0}
        max={1}
        step={0.01}
        value={item.metalness}
        change={(metalness) => paint({ metalness })}
      />
      <Slider
        label="不透明度"
        min={0.01}
        max={1}
        step={0.01}
        value={item.opacity}
        change={(opacity) => paint({ opacity })}
      />
      <Slider
        label="自发光"
        min={0}
        max={8}
        step={0.05}
        value={item.glow}
        change={(glow) => paint({ glow })}
      />
      <label className="lyg-toggle">
        平面着色
        <input type="checkbox" checked={item.flat} onChange={(e) => paint({ flat: e.target.checked })} />
      </label>
      {item.kind === 'mesh' && (
        <label className="lyg-toggle">
          保留原始材质
          <input
            type="checkbox"
            checked={item.originalMaterial === true}
            onChange={(e) => apply({ originalMaterial: e.target.checked }, false)}
          />
        </label>
      )}
    </div>
  )
}

function ShapeControls({
  item,
  apply,
}: {
  item: Part
  apply: (patch: Partial<Part>, combine?: boolean) => void
}) {
  const facets = item.kind === 'gem'
  const curved = item.kind === 'lathe' || item.kind === 'pipe'
  const [editing, open] = useState(false)
  return (
    <div className="lyg-fields">
      <h3>几何参数</h3>
      <Triplet
        name={curved ? '控制框' : '尺寸'}
        value={item.size}
        positive
        change={(size) => apply({ size })}
      />
      {curved && (
        <button className="btn sm" data-edit-curve="" onClick={() => open(true)}>
          {item.kind === 'lathe' ? '编辑车削轮廓' : '编辑管线路径'} ·{' '}
          {item.profile?.length ?? item.path?.length} 点
        </button>
      )}
      {editing && (
        <CurveEditor item={item} apply={(patch) => apply(patch, false)} close={() => open(false)} />
      )}
      {item.kind === 'pipe' && (
        <Slider
          label="管半径"
          min={0.001}
          max={0.5}
          step={0.005}
          value={item.radius}
          change={(radius) => apply({ radius })}
        />
      )}
      {!['wedge', 'box', 'rounded', 'arch'].includes(item.kind) && (
        <Slider
          label={facets ? '细分' : '边数'}
          min={facets ? 0 : 3}
          max={facets ? 3 : 64}
          step={1}
          value={item.sides}
          change={(n) => apply({ sides: Math.round(n) })}
        />
      )}
      {item.kind === 'cylinder' && (
        <Slider
          label="顶部比例"
          min={0}
          max={3}
          step={0.05}
          value={item.top}
          change={(top) => apply({ top })}
        />
      )}
      {['rounded', 'torus', 'arch'].includes(item.kind) && (
        <Slider
          label={item.kind === 'rounded' ? '圆角' : '厚度'}
          min={0.02}
          max={item.kind === 'torus' ? 0.24 : 0.45}
          step={0.01}
          value={item.radius}
          change={(radius) => apply({ radius })}
        />
      )}
    </div>
  )
}

export function PartProperties({
  item,
  editor,
  stage,
  run,
  steps = normalSnap,
  chooseSteps,
}: InspectorProps & { item: Part; steps?: Vec3; chooseSteps: (steps: Vec3) => void }) {
  const [arrange, showArrange] = useState<Arrangement>()
  const [snapping, setSnap] = useState(false)
  const { parts } = editor.scene
  const locked = branchFlag(item, parts, 'locked')
  const owned = descendants(parts, item.id)
  const parents = parts.filter((node) => node.kind === 'group' && !owned.has(node.id))
  const apply = (patch: Partial<Part>, combine = true) => editor.patch(item.id, patch, combine)
  const type = item.kind === 'group' ? '分组' : item.kind === 'mesh' ? '导入网格' : shapes[item.kind]
  function setParent(parent?: string) {
    if (!stage.current) throw new Error('请等待画布加载。')
    const transform = stage.current.relative(item.id, parent)
    apply({ ...transform, parent }, false)
  }
  return (
    <>
      <div className="lyg-fields">
        <div className="lyg-property-head">
          <span>{type}</span>
          <IconButton
            icon={Focus}
            label="聚焦对象"
            size={15}
            onClick={() => stage.current?.focus(item.id)}
          />
          <IconButton
            icon={item.hidden ? EyeOff : Eye}
            label={item.hidden ? '显示' : '隐藏'}
            size={15}
            onClick={() => apply({ hidden: !item.hidden }, false)}
          />
          <IconButton
            icon={item.locked ? Lock : LockOpen}
            label={item.locked ? '解锁' : '锁定'}
            size={15}
            onClick={() => apply({ locked: !item.locked }, false)}
          />
          <IconButton
            icon={Copy}
            label="复制对象"
            size={15}
            onClick={() => run(() => editor.duplicate())}
          />
          <IconButton
            icon={Trash2}
            label="删除对象"
            size={15}
            disabled={locked}
            onClick={() => editor.remove()}
          />
        </div>
        <input
          aria-label="对象名称"
          className="lyg-name"
          maxLength={100}
          value={item.name}
          disabled={locked}
          onChange={(e) => apply({ name: e.currentTarget.value })}
        />
        <label className="lyg-parent">
          <span>上一级</span>
          <select
            value={item.parent ?? ''}
            disabled={locked}
            onChange={(e) => {
              const value = e.currentTarget.value
              run(() => setParent(value || undefined))
            }}
          >
            <option value="">场景根目录</option>
            {parents.map((folder) => (
              <option key={folder.id} value={folder.id} disabled={branchFlag(folder, parts, 'locked')}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>
        {locked && <small>对象或所属分组已锁定。</small>}
        {editor.scene.animations?.some((clip) => clip.tracks.some((t) => t.part === item.id)) && (
          <small>此图层有动画。此处编辑基础造型，删除或解组会移除此图层的轨道。</small>
        )}
      </div>
      <fieldset disabled={locked}>
        <div className="lyg-fields">
          <h3>
            变换
            <IconButton
              icon={RotateCcw}
              label="清除旋转和缩放"
              size={14}
              onClick={() => apply({ rotation: [0, 0, 0], scale: [1, 1, 1] }, false)}
            />
          </h3>
          <Triplet name="位置" value={item.position} change={(position) => apply({ position })} />
          <Triplet
            name="旋转 °"
            step={5}
            value={item.rotation}
            change={(rotation) => apply({ rotation })}
          />
          <Triplet name="缩放" positive value={item.scale} change={(scale) => apply({ scale })} />
          <button
            type="button"
            className="btn sm"
            aria-label="吸附步长和数值对齐"
            onClick={() => setSnap(true)}
          >
            吸附　{steps[0]} · {steps[1]}° · {steps[2]} 倍
          </button>
          <div className="lyg-arrange">
            <button
              title="沿 X 和 Z 轴居中"
              onClick={() => run(() => stage.current?.align(item.id, 'center'))}
            >
              居中
            </button>
            <button
              title="将物体底部移到 Y=0"
              onClick={() => run(() => stage.current?.align(item.id, 'ground'))}
            >
              落地
            </button>
            <button data-arrange="array" onClick={() => showArrange('array')}>
              阵列
            </button>
          </div>
          <div className="lyg-arrange">
            <button data-arrange="contact" onClick={() => showArrange('contact')}>
              贴合
            </button>
            <button onClick={() => run(() => editor.group())}>成组</button>
            {item.kind === 'group' && (
              <button
                onClick={() =>
                  run(() => {
                    const current = stage.current
                    if (!current) throw new Error('请等待画布加载。')
                    editor.ungroup((child, parent) => current.relative(child, parent))
                  })
                }
              >
                解组
              </button>
            )}
          </div>
        </div>
        {item.kind !== 'group' && item.kind !== 'mesh' && <ShapeControls item={item} apply={apply} />}
        {item.kind !== 'group' && <FinishControls item={item} apply={apply} />}
      </fieldset>
      {arrange && (
        <ArrangeDialog editor={editor} item={item} kind={arrange} close={() => showArrange(undefined)} />
      )}
      {snapping && (
        <SnapDialog
          item={item}
          steps={steps}
          choose={chooseSteps}
          apply={(patch) => apply(patch, false)}
          close={() => setSnap(false)}
        />
      )}
    </>
  )
}

export function SceneProperties({ editor, stage }: Pick<InspectorProps, 'editor' | 'stage'>) {
  const { lighting: l, camera } = editor.scene
  return (
    <>
      <div className="lyg-fields">
        <h3>环境</h3>
        <Tone name="背景" value={l.background} change={(background) => editor.light({ background })} />
        <div className="lyg-swatches">
          {['#f6f7f8', '#ecddcf', '#f2d8da', '#e5e2f6', '#cee3ee', '#c8dcd4', '#505969', '#1d2430'].map(
            (color) => (
              <button
                key={color}
                style={{ backgroundColor: color }}
                title={color}
                aria-label={'背景色 ' + color}
                aria-pressed={l.background === color}
                onClick={() => editor.light({ background: color })}
              />
            ),
          )}
        </div>
        <label className="lyg-toggle">
          地面网格
          <input
            type="checkbox"
            checked={l.grid}
            onChange={(e) => editor.light({ grid: e.target.checked })}
          />
        </label>
        <label className="lyg-toggle">
          光照阴影
          <input
            type="checkbox"
            checked={l.shadows}
            onChange={(e) => editor.light({ shadows: e.target.checked })}
          />
        </label>
      </div>
      <div className="lyg-fields">
        <h3>灯光</h3>
        <Tone name="主光颜色" value={l.sun} change={(sun) => editor.light({ sun })} />
        <Slider
          label="主光强度"
          value={l.power}
          min={0}
          max={10}
          step={0.1}
          change={(power) => editor.light({ power })}
        />
        <Slider
          label="环境亮度"
          value={l.ambient}
          min={0}
          max={6}
          step={0.1}
          change={(ambient) => editor.light({ ambient })}
        />
        <Slider
          label="方位角 °"
          value={l.azimuth}
          min={-180}
          max={180}
          step={1}
          change={(azimuth) => editor.light({ azimuth })}
        />
        <Slider
          label="仰角 °"
          value={l.elevation}
          min={5}
          max={90}
          step={1}
          change={(elevation) => editor.light({ elevation })}
        />
      </div>
      <div className="lyg-fields">
        <h3>
          相机 <IconButton icon={Focus} label="全部入镜" size={15} onClick={() => stage.current?.focus()} />
        </h3>
        <label className="lyg-toggle">
          正交投影
          <input
            type="checkbox"
            checked={camera.orthographic}
            onChange={(e) => editor.camera({ ...camera, orthographic: e.target.checked })}
          />
        </label>
        <Slider
          label="视角 °"
          value={camera.fov}
          min={12}
          max={95}
          step={1}
          change={(fov) => editor.camera({ ...camera, fov })}
        />
        <small>拖动画布旋转，滚轮或双指缩放，右键或双指平移。</small>
      </div>
    </>
  )
}
