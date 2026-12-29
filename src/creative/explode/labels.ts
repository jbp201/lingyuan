import { Vector3, type Camera } from 'three'
import { at, fraction, type Plan } from './plan'
import type { Travel } from './layout'

export type LabelMode = 'all' | 'current' | 'off'
export interface Overlay {
  plan: Plan
  frame: number
  selected?: string
  picks?: Set<string>
  piece?: string
  mode: LabelMode
  trail: boolean
  highlight?: Travel[]
  reverse?: boolean
}
type Point = { x: number; y: number }
export interface Hit extends Point {
  id: string
  w: number
  h: number
}
interface Label extends Point {
  row: Travel
  active: boolean
  focused: boolean
  selectedPiece?: string
  from?: Point
  labelY: number
}
function shorten(ctx: CanvasRenderingContext2D, s: string, width: number) {
  if (ctx.measureText(s).width <= width) return s
  let value = ''
  for (const c of s) {
    if (ctx.measureText(value + c + '…').width > width) break
    value += c
  }
  return value + '…'
}
function point(
  p: Vector3,
  camera: Camera,
  width: number,
  height: number,
  strict = false,
): Point | undefined {
  const v = p.clone().applyMatrix4(camera.matrixWorldInverse)
  if (v.z >= 0) return
  v.applyMatrix4(camera.projectionMatrix)
  if (
    ![v.x, v.y, v.z].every(Number.isFinite) ||
    Math.abs(v.z) > 1 ||
    Math.abs(v.x) > 3 ||
    Math.abs(v.y) > 3
  )
    return
  if (strict && (Math.abs(v.x) > 1 || Math.abs(v.y) > 1)) return
  return { x: ((v.x + 1) * width) / 2, y: ((1 - v.y) * height) / 2 }
}
function spreadLabels(labels: Label[], height: number, step: number) {
  labels.sort((a, b) => a.y - b.y)
  let y = step / 2
  for (const l of labels) {
    l.labelY = Math.max(y, l.y)
    y = l.labelY + step
  }
  y = height - step / 2
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i]
    l.labelY = Math.min(y, l.labelY)
    y = l.labelY - step
  }
}

/** A flattened import may contain hundreds of parts around a single joint.
 * Prioritize explicit picks, then disperse the remaining leaders spatially. */
function thin(labels: Label[], limit: number) {
  if (labels.length <= limit) return
  const rank = (l: Label) => (l.focused ? 0 : l.active ? 1 : l.row.fixed === '基准' ? 2 : 3)
  const pool = labels.splice(0).sort((a, b) => rank(a) - rank(b))
  const distance = new Map<Label, number>()
  labels.push(pool.shift()!)
  while (pool.length && labels.length < limit) {
    const last = labels[labels.length - 1]
    let best = -1,
      index = 0
    for (const [i, candidate] of pool.entries()) {
      const d = Math.min(
        distance.get(candidate) ?? Infinity,
        (candidate.x - last.x) ** 2 + (candidate.y - last.y) ** 2,
      )
      distance.set(candidate, d)
      if (rank(candidate) === rank(pool[0]) && d > best) {
        best = d
        index = i
      }
    }
    if (best < 14 * 14 && rank(pool[0]) === 3) break
    labels.push(pool.splice(index, 1)[0])
  }
}

/** Draw against the current renderer's projection. It may differ for capture,
 * on a rotated phone or after the user changes the orthographic zoom. */
export function drawLabels(
  canvas: HTMLCanvasElement,
  camera: Camera,
  overlay: Overlay,
  scale: number,
  photo = false,
) {
  const { plan, frame, selected, piece, mode, trail } = overlay
  const hits: Hit[] = []
  const ctx = canvas.getContext('2d')
  if (!ctx) return hits
  if (!photo) ctx.clearRect(0, 0, canvas.width, canvas.height)
  const w = canvas.width / scale,
    h = canvas.height / scale
  if (w < 80 || h < 45 || mode === 'off') return hits
  const highlighted = overlay.highlight ?? at(plan, frame).rows
  const back = overlay.reverse ?? (frame > plan.total - plan.spread && frame < plan.total)
  const activeColor = overlay.reverse ? '#136961' : '#8c4118'
  const on = new Set(highlighted.map((row) => row.unit.id))
  const picked = piece && plan.inventory.pieces.find((p) => p.part.id === piece)
  const list: Label[] = []
  for (const unit of plan.inventory.units) {
    const row = plan.byUnit.get(unit.id)!
    const focused = unit.id === selected || !!overlay.picks?.has(unit.id)
    const active = on.has(unit.id)
    if (mode === 'current' && !(focused || active)) continue
    const part = focused && picked && plan.inventory.owner.get(picked.part.id) === unit ? picked : undefined
    const home = part ? part.box.getCenter(new Vector3()) : unit.center
    const current = home.clone().addScaledVector(row.delta, fraction(row, plan.total, frame))
    const target = point(current, camera, w, h, true)
    if (!target) continue
    const origin = back && active ? home.clone().add(row.delta) : home
    const from = trail && (focused || active) ? point(origin, camera, w, h) : undefined
    list.push({
      ...target,
      row,
      focused,
      active,
      from,
      labelY: 0,
      selectedPiece: part ? plan.inventory.byPiece.get(part.part.id)?.code : undefined,
    })
  }
  const step = photo ? 32 : 35
  const perSide = Math.max(1, Math.min(photo ? 14 : w < 460 && h < 290 ? 3 : 7, Math.floor(h / step)))
  thin(list, perSide * 2)
  list.sort((a, b) => a.x - b.x)
  const balance = Math.floor(list.length * 0.32)
  const leftCount = Math.min(
    perSide,
    list.length - balance,
    Math.max(balance, list.length - perSide, list.filter((l) => l.x < w / 2).length),
  )
  const left = list.slice(0, leftCount),
    right = list.slice(leftCount)
  spreadLabels(left, h, step)
  spreadLabels(right, h, step)
  ctx.save()
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.textBaseline = 'middle'
  const badges: { l: Label; width: number; text: string; edge: number }[] = []
  for (const l of list) {
    if (l.from && Math.hypot(l.from.x - l.x, l.from.y - l.y) > 12) {
      const { x, y } = l.from
      ctx.strokeStyle = 'rgba(22,50,72,.78)'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(x, y, 4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(l.x, l.y)
      ctx.stroke()
      ctx.setLineDash([])
      if (l.active && Math.hypot(l.from.x - l.x, l.from.y - l.y) > 26) {
        ctx.save()
        ctx.translate(l.x, l.y)
        ctx.rotate(Math.atan2(l.y - y, l.x - x))
        ctx.beginPath()
        ctx.moveTo(-5, 0)
        ctx.lineTo(-14, -4.5)
        ctx.lineTo(-14, 4.5)
        ctx.closePath()
        ctx.fillStyle = activeColor
        ctx.fill()
        ctx.lineWidth = 1.1
        ctx.strokeStyle = '#ffffffdd'
        ctx.stroke()
        ctx.restore()
      }
    }
  }
  for (const [isLeft, items] of [
    [true, left],
    [false, right],
  ] as const) {
    for (const l of items) {
      const free = (isLeft ? l.x : w - l.x) - 34
      const code = l.selectedPiece
        ? free < 84
          ? l.selectedPiece
          : l.row.unit.code + ' / ' + l.selectedPiece
        : l.row.unit.code
      ctx.font = '650 12px system-ui, sans-serif'
      const limit = Math.min(w * 0.25, free, 202)
      const name = (l.selectedPiece && picked ? picked.part.name : l.row.unit.part.name).replace(
        /^\d+\s*·\s*/,
        '',
      )
      const text =
        !overlay.highlight && (w >= 640 || photo) && limit >= 105
          ? shorten(ctx, code + '  ' + name, limit - 16)
          : code
      const width = Math.ceil(ctx.measureText(text).width) + 17
      const margin = w < 480 ? 7 : 12
      const edge = isLeft ? margin : w - margin - width
      const join = isLeft ? edge + width : edge
      ctx.beginPath()
      ctx.moveTo(join, l.labelY)
      ctx.lineTo(join + (isLeft ? 9 : -9), l.labelY)
      ctx.lineTo(l.x, l.y)
      ctx.lineWidth = 3.5
      ctx.strokeStyle = 'rgba(255,255,255,.85)'
      ctx.stroke()
      ctx.lineWidth = l.focused || l.active ? 1.9 : 1.2
      ctx.strokeStyle = l.active ? activeColor : l.focused ? '#006d69' : '#304d63'
      ctx.stroke()
      ctx.fillStyle = ctx.strokeStyle
      ctx.strokeStyle = '#fff'
      ctx.beginPath()
      ctx.arc(l.x, l.y, l.focused ? 4.5 : 3.2, 0, 2 * Math.PI)
      ctx.lineWidth = 1.6
      ctx.fill()
      ctx.stroke()
      badges.push({ l, width, text, edge })
    }
  }
  for (const { l, width, text, edge } of badges) {
    ctx.beginPath()
    ctx.roundRect(edge, l.labelY - 12, width, 24, 6)
    ctx.fillStyle = l.active ? activeColor : l.focused ? '#00655e' : '#173346'
    ctx.fill()
    ctx.lineWidth = 1.1
    ctx.strokeStyle = '#ffffffdc'
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.fillText(text, edge + 8, l.labelY)
    hits.push({ x: edge - 3, y: l.labelY - 17, w: width + 6, h: 34, id: l.row.unit.id })
  }
  ctx.restore()
  return hits
}
