import { useRef, useState, type PointerEvent } from 'react'
import { Check, Minus, Plus, RotateCcw } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import { paths, profiles, readPath, readProfile, type ProfilePoint } from './curve-data'
import { emptyScene, type Part, type Vec3 } from './scene'
import { Miniature } from './Miniature'
import { Options, Quantity } from './Inputs'

type Point = ProfilePoint | Vec3
type Plane = 'xy' | 'xz' | 'zy'
const planes = { xy: [0, 1, 1, 1], xz: [0, 2, 1, -1], zy: [2, 1, -1, 1] } as const
const round = (n: number) => Math.round(n * 10000) / 10000
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

function Plot({
  points,
  selected,
  select,
  plane,
  adjust,
}: {
  points: Point[]
  selected: number
  select: (n: number) => void
  plane: Plane
  adjust: (i: number, p: Point) => void
}) {
  const target = useRef<number | undefined>(undefined)
  const profile = points[0].length === 2
  const [ax, ay, sx, sy] = planes[plane]
  const project = (p: Point) =>
    profile
      ? [23 + p[0] * 250, 210 - p[1] * 188]
      : [148 + (p[ax] ?? 0) * sx * 125, 116 - (p[ay] ?? 0) * sy * 94]
  function drag(e: PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget
    const i = target.current
    if (i === undefined || !svg.hasPointerCapture(e.pointerId)) return
    const ctm = svg.getScreenCTM()
    if (!ctm) return
    const cursor = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    const p = points[i]
    if (p.length === 2) adjust(i, [round((cursor.x - 23) / 250), round((210 - cursor.y) / 188)])
    else {
      const next: Vec3 = [...p]
      next[ax] = round(((cursor.x - 148) * sx) / 125)
      next[ay] = round(((116 - cursor.y) * sy) / 94)
      adjust(i, next)
    }
  }
  const line = points.map((p) => project(p).join(',')).join(' ')
  return (
    <svg
      viewBox="0 0 296 232"
      className="lyg-plot"
      aria-label={profile ? '轮廓编辑区' : '路径编辑区'}
      role="group"
      onPointerMove={drag}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        const i =
          e.target instanceof Element ? e.target.closest('[data-point]')?.getAttribute('data-point') : null
        if (!i) return
        select(Number(i))
        target.current = Number(i)
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onLostPointerCapture={() => {
        target.current = undefined
      }}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} className="lyg-grid-line" d={`M${23 + 31.25 * i} 22v188M23 ${22 + 23.5 * i}h250`} />
      ))}
      {profile ? (
        <polygon className="lyg-plot-fill" points={`23,210 ${line} 23,22`} />
      ) : (
        <path className="lyg-plot-cross" d="M148 22v188M23 116h250" />
      )}
      <polyline points={line} className="lyg-plot-spine" />
      {points.map((p, i) => {
        const [x, y] = project(p)
        return (
          <g
            key={i}
            transform={`translate(${x},${y})`}
            data-point={i}
            role="button"
            aria-label={`选中控制点 ${i + 1}`}
            tabIndex={0}
            aria-pressed={selected === i}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                select(i)
                e.preventDefault()
              }
            }}
          >
            <circle r={13} fill="transparent" />
            <circle r={selected === i ? 6 : 4.2} className="lyg-plot-handle" />
          </g>
        )
      })}
      <text x="8" y="15">
        {profile ? '高' : (sy < 0 ? '−' : '') + 'XYZ'[ay]}
      </text>
      <text x="243" y="227">
        {profile ? '半径' : (sx < 0 ? '−' : '') + 'XYZ'[ax]}
      </text>
    </svg>
  )
}

export function CurveEditor({
  item,
  apply,
  close,
}: {
  item: Part
  apply: (change: Partial<Part>) => void
  close: () => void
}) {
  const lathe = item.kind === 'lathe'
  const [points, setPoints] = useState<Point[]>(() => item.profile ?? item.path ?? [])
  const [plane, view] = useState<Plane>('xy')
  const [current, select] = useState(0)
  const [sides, facets] = useState(item.sides)
  const [radius, width] = useState(item.radius)
  const [error, fail] = useState('')
  const active = points[current]
  function update(next: Point[], index = current) {
    try {
      setPoints(lathe ? readProfile(next) : readPath(next))
      select(index)
      fail('')
    } catch (e) {
      fail(e instanceof Error ? e.message : '控制点无效。')
    }
  }
  function move(i: number, p: Point) {
    const copy = points.slice()
    if (p.length === 2) {
      const y =
        i === 0
          ? 0
          : i === points.length - 1
            ? 1
            : clamp(p[1], points[i - 1][1] + 0.001, points[i + 1][1] - 0.001)
      copy[i] = [clamp(p[0], 0.01, 1), round(y)]
    } else copy[i] = [clamp(p[0], -1, 1), clamp(p[1], -1, 1), clamp(p[2], -1, 1)]
    update(copy, i)
  }
  function add() {
    const i = Math.min(points.length - 2, current)
    const a = points[i],
      b = points[i + 1]
    const x = round((a[0] + b[0]) / 2),
      y = round((a[1] + b[1]) / 2)
    const middle: Point = a.length === 3 && b.length === 3 ? [x, y, round((a[2] + b[2]) / 2)] : [x, y]
    const copy = points.slice()
    copy.splice(i + 1, 0, middle)
    update(copy, i + 1)
  }
  const change: Partial<Part> = lathe
    ? { sides, profile: readProfile(points) }
    : { sides, radius, path: readPath(points) }
  const preview = emptyScene()
  preview.parts = [
    {
      ...item,
      ...change,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      parent: undefined,
      hidden: false,
    },
  ]
  const ends = current === 0 || current === points.length - 1
  return (
    <Modal
      title={lathe ? '编辑车削轮廓' : '编辑管线路径'}
      hint={lathe ? '沿 Y 轴旋转，拖动轮廓或输入比例。' : '在不同平面拖动控制点，管口自动封闭。'}
      close={close}
      wide
      extra="lyg-modal lyg-model-dialog lyg-curve-dialog"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            data-curve-apply=""
            onClick={() => {
              apply(change)
              close()
            }}
          >
            <Check size={16} />
            应用造型
          </button>
        </>
      }
    >
      <div className="lyg-model-split">
        <div>
          <Miniature scene={preview} label="曲线生成的实际网格" />
          <div className="lyg-quick-row">
            {(lathe ? profiles : paths).map(({ name, points: p }) => (
              <button className="btn sm" key={name} onClick={() => update(p, 0)}>
                {name}
              </button>
            ))}
            <IconButton
              label="重置造型"
              icon={RotateCcw}
              onClick={() => {
                update(item.profile ?? item.path ?? [], 0)
                facets(item.sides)
                width(item.radius)
              }}
            />
          </div>
          <div className="lyg-form-row">
            <Quantity label="环向边数" min={3} max={64} step={1} value={sides} change={facets} />
            {!lathe && (
              <Quantity label="管半径" min={0.001} max={0.5} step={0.005} value={radius} change={width} />
            )}
          </div>
        </div>
        <div>
          {!lathe && (
            <Options
              name="投影面"
              choices={[
                ['xy', '正面 XY'],
                ['xz', '顶面 XZ'],
                ['zy', '右面 ZY'],
              ]}
              value={plane}
              choose={view}
            />
          )}
          <Plot points={points} plane={plane} adjust={move} selected={current} select={select} />
          <div className="lyg-quick-row">
            <select
              aria-label="当前控制点"
              className="lyg-select"
              value={current}
              onChange={(e) => select(Number(e.target.value))}
            >
              {points.map((_, i) => (
                <option key={i} value={i}>
                  点 {i + 1} / {points.length}
                </option>
              ))}
            </select>
            <IconButton label="插入中间点" icon={Plus} disabled={points.length >= 24} onClick={add} />
            <IconButton
              label="移除当前点"
              icon={Minus}
              disabled={points.length <= 2 || (lathe && ends)}
              onClick={() =>
                update(
                  points.filter((_, i) => i !== current),
                  Math.max(0, current - 1),
                )
              }
            />
          </div>
          <div className="lyg-form-row" key={current}>
            {active.map((n, i) => (
              <Quantity
                key={i}
                label={lathe ? (i ? '高度比' : '半径比') : 'XYZ'[i]}
                min={lathe ? (i ? 0 : 0.01) : -1}
                max={1}
                step={0.01}
                value={n}
                disabled={lathe && i === 1 && ends}
                change={(v) => {
                  const next: Point = [...active]
                  next[i] = v
                  move(current, next)
                }}
              />
            ))}
          </div>
          <p className="lyg-note">
            {lathe
              ? '首尾高度固定为 0 和 1，满径和总高由控制框决定。'
              : '−1 至 1 表示控制框两端。弯曲过急可能出现局部穿插。'}
          </p>
          {error && (
            <p role="alert" className="lyg-error">
              {error}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
