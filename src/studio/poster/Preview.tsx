import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize, MoveHorizontal, Minus, Plus } from 'lucide-react'
import { Button } from '../shared'
import type { Element, Plan } from './drawing'
import { numberOf } from './model'

function Mark({ item }: { item: Element }) {
  switch (item.kind) {
    case 'rect':
      return <rect x={item.x} y={item.y} width={item.w} height={item.h} fill={item.color} />
    case 'circle':
      return <circle cx={item.x + item.w / 2} cy={item.y + item.h / 2} r={item.w / 2} fill={item.color} />
    case 'line':
      return (
        <line
          x1={item.x}
          y1={item.y}
          x2={item.x2}
          y2={item.y2}
          stroke={item.color}
          strokeWidth={item.weight}
        />
      )
    case 'image':
      return <image href={item.image.data} x={item.x} y={item.y} width={item.w} height={item.h} />
    case 'text': {
      const { x, y, w, size, step, color, align, bold } = item
      const start = x + (align === 'center' ? w / 2 : align === 'right' ? w : 0)
      return (
        <text
          textAnchor={align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'}
          fontSize={size}
          fill={color}
          fontWeight={bold ? 700 : 400}
          style={{ whiteSpace: 'pre' }}
        >
          {item.rows.map((s, i) => (
            <tspan key={i} x={start} y={y + step * i + step / 2 + size * 0.38}>
              {s}
            </tspan>
          ))}
        </text>
      )
    }
    case 'qr':
      return (
        <path
          fill="#000000"
          shapeRendering="crispEdges"
          d={item.parts
            .slice(1)
            .map((p) => `M${p.x} ${p.y}h${p.w}v${p.h}h-${p.w}Z`)
            .join('')}
        />
      )
    default:
      return (
        <g>
          {item.parts.map((element, i) => (
            <Mark key={i} item={element} />
          ))}
        </g>
      )
  }
}

interface SheetProps {
  plan: Plan
  active?: string
  choose?: (id: string) => void
}
export function Sheet({ plan, active, choose }: SheetProps) {
  const clip = 'poster' + useId().replace(/\W/g, '')
  const { w, h, first, last, groups } = plan
  const overflow = groups.some((g) => g.overflow)
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${w} ${h}`}
      className="lypo-sheet"
      aria-label="海报版面"
      role={choose ? 'group' : 'img'}
    >
      <rect width={w} height={h} fill="#FFFFFF" />
      <defs>
        <clipPath id={clip}>
          <rect x="0" y={first} width={w} height={Math.max(0, last - first)} />
        </clipPath>
      </defs>
      {groups.map((g, i) => {
        const mast = g.id === 'header',
          foot = g.id === 'footer'
        const name = mast ? '标题区' : foot ? '页脚' : '区块 ' + numberOf(i - 1)
        const selected = g.id === active
        const risk = g.overflow || plan.issues.some((issue) => issue.id === g.id && issue.stop)
        return (
          <g
            key={g.id}
            clipPath={mast || foot ? undefined : 'url(#' + clip + ')'}
            role={choose ? 'button' : undefined}
            aria-label={choose ? '编辑' + name : undefined}
            aria-pressed={choose ? selected : undefined}
            tabIndex={choose && (!g.overflow || g.y < last) ? 0 : undefined}
            onClick={() => choose?.(g.id)}
            onKeyDown={(e) => {
              if (choose && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                choose(g.id)
              }
            }}
          >
            <g transform={`translate(${g.x} ${g.y})`}>
              {g.items.map((part, n) => (
                <Mark item={part} key={n} />
              ))}
              {choose && (
                <rect
                  x={-7}
                  y={-6}
                  width={g.w + 14}
                  height={g.h + 12}
                  fill="transparent"
                  stroke={risk ? '#c14243' : selected ? '#7371E5' : 'transparent'}
                  strokeWidth={w / 530}
                  strokeDasharray={risk ? '10 8' : undefined}
                />
              )}
            </g>
          </g>
        )
      })}
      {overflow && (
        <path d={`M0 ${last}H${w}`} stroke="#c14243" strokeWidth={w / 330} strokeDasharray="15 8" />
      )}
    </svg>
  )
}

interface StageProps {
  plan: Plan
  children: ReactNode
  focus?: string
}
export function Stage({ plan, children, focus }: StageProps) {
  const root = useRef<HTMLDivElement>(null)
  const [area, measure] = useState({ w: 0, h: 0 })
  const [zoom, adjust] = useState<'fit' | 'width' | number>('fit')
  const fit = Math.max(0.05, Math.min(area.w / plan.w, area.h / plan.h))
  const scale = zoom === 'fit' ? fit : zoom === 'width' ? Math.max(fit, area.w / plan.w) : zoom * fit
  const ratio = scale / fit
  const max = Math.max(6, area.w / (plan.w * fit))
  const width = Math.round(plan.w * scale),
    height = Math.round(plan.h * scale)
  const center = useRef<{ x: number; y: number } | null>(null)
  const prior = useRef('')
  useLayoutEffect(() => {
    const target = root.current!
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) measure({ w: Math.max(10, r.width - 12), h: Math.max(10, r.height - 12) })
      else {
        measure({ w: 0, h: 0 })
        prior.current = ''
      }
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !area.w) return
    const click = center.current
    const target = focus && focus !== prior.current ? plan.groups.find((g) => g.id === focus) : undefined
    if (click || target) {
      const offset = target
        ? {
            x: (target.x + target.w / 2) / plan.w,
            y: Math.min(1, (target.y + Math.min(target.h / 2, (el.clientHeight / scale) * 0.38)) / plan.h),
          }
        : click!
      el.scrollTo({
        left: offset.x * el.scrollWidth - el.clientWidth / 2,
        top: offset.y * el.scrollHeight - el.clientHeight / 2,
      })
    }
    prior.current = focus ?? ''
    center.current = null
  }, [width, height, focus, area, plan])
  function resize(next: typeof zoom) {
    const el = root.current
    if (el)
      center.current = {
        x: (el.scrollLeft + el.clientWidth / 2) / Math.max(el.scrollWidth, 1),
        y: (el.scrollTop + el.clientHeight / 2) / Math.max(el.scrollHeight, 1),
      }
    adjust(next)
  }
  return (
    <div className="lypo-stage">
      <div className="lypo-scroll" ref={root}>
        <div className="lypo-surface" style={{ width, height }}>
          {children}
        </div>
      </div>
      <div className="lypo-zoom" role="group" aria-label="版面缩放">
        <Button
          icon={Minus}
          label="缩小预览"
          disabled={ratio <= 1.01}
          onClick={() => resize(Math.max(1, ratio / 1.4))}
        />
        <span>{Math.round(ratio * 100)}%</span>
        <Button
          icon={Plus}
          label="放大预览"
          disabled={ratio >= max - 0.01}
          onClick={() => resize(Math.min(max, ratio * 1.4))}
        />
        <i />
        <Button
          icon={Maximize}
          label="适合整页"
          aria-pressed={zoom === 'fit'}
          onClick={() => resize('fit')}
        />
        <Button
          icon={MoveHorizontal}
          label="适合宽度"
          aria-pressed={zoom === 'width'}
          onClick={() => resize('width')}
        />
      </div>
    </div>
  )
}
