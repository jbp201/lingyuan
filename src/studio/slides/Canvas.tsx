import { memo, useId, useMemo, lazy, Suspense } from 'react'
import type { Deck, SlideTheme } from '../model'
import { slideLayout } from './layout'
import { containsEquation } from './math-text'
const Equation = lazy(() => import('./Equation'))
import { themes } from './outline'
import { canvasFamily, hasDesign } from './themes/catalog'
import { unitRun } from './themes/readability'
import { printNumber, type ChartData } from './data'
import {
  abbreviate,
  em,
  onBrand,
  reveal,
  seriesColors,
  wrapText,
  type CellStyle,
  type Piece,
} from './typography'

function Plot({
  chart: c,
  width: w,
  height: h,
  theme,
}: {
  chart: ChartData
  width: number
  height: number
  theme: SlideTheme
}) {
  const colors = seriesColors[theme],
    style = themes[theme]
  const horizontal = c.kind === 'bars',
    line = c.kind === 'line'
  const left = horizontal ? 207 : 118
  const right = w - (horizontal ? 82 : 47)
  const top = 57,
    bottom = h - 48
  const one = c.series.length === 1
  const range = c.max - c.min
  const fraction = (value: number) => (value - c.min) / range
  const toX = (value: number) => left + (right - left) * fraction(value)
  const toY = (value: number) => bottom - (bottom - top) * fraction(value)
  const length = c.labels.length
  const spacing = (horizontal ? bottom - top : right - left) / length
  const group = spacing * 0.68
  const bar = group / c.series.length
  const ticks = Array.from({ length: Math.round(range / c.step) + 1 }, (_, i) => c.min + c.step * i)
  const labelSize = Math.min(21, Math.max(14, spacing * 0.55))
  const chartLabels = one && length <= 10
  const col = w / c.series.length
  const names = c.series.map((series) => abbreviate(series.name, (col - 62) / 18))
  const sizes = names.map((s) => 32 + em(s) * 18)
  const total = sizes.reduce((a, b) => a + b, 0)
  const gap = Math.max(0, Math.min(36, (w - total - 12) / Math.max(1, sizes.length - 1)))
  let next = (w - total - gap * (sizes.length - 1)) * 0.5
  const legends = sizes.map((size, i) => {
    const x = hasDesign(theme) ? next : i * col + 10
    next += size + gap
    return x
  })
  return (
    <g>
      {names.map((name, i) => {
        const x = legends[i]
        return (
          <g key={i}>
            <rect x={x} y={8} width={22} height={12} fill={colors[i]} rx={2} />
            <text x={x + 32} y={22} fontWeight={600} fill={style.ink} fontSize={18}>
              {name}
            </text>
          </g>
        )
      })}
      {ticks.map((v, i) => {
        const value = Math.abs(v) < c.step * 0.00001 ? 0 : v
        return (
          <g key={i}>
            <line
              x1={horizontal ? toX(value) : left}
              x2={horizontal ? toX(value) : right}
              y1={horizontal ? top : toY(value)}
              y2={horizontal ? bottom : toY(value)}
              stroke={value === 0 ? style.ink : style.brand}
              strokeOpacity={value === 0 ? 0.33 : 0.16}
              strokeWidth={value === 0 ? 2 : 1}
            />
            <text
              x={horizontal ? toX(value) : left - 18}
              y={horizontal ? bottom + 31 : toY(value) + 6}
              textAnchor={horizontal ? 'middle' : 'end'}
              fontSize={17}
              fill={style.ink}
            >
              {printNumber(value, c.percent)}
            </text>
          </g>
        )
      })}
      {c.labels.map((label, i) => {
        const x = horizontal ? left - 17 : left + spacing * (i + 0.5),
          y = horizontal ? top + spacing * (i + 0.5) + 6 : bottom + 30
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor={horizontal ? 'end' : 'middle'}
            fill={style.ink}
            fontSize={labelSize}
          >
            {abbreviate(label, horizontal ? 8.8 : Math.max(1, (spacing - 24) / labelSize))}
          </text>
        )
      })}
      {c.series.map((series, i) => {
        const points = series.values.map((v, j) => [left + spacing * (j + 0.5), toY(v)])
        return (
          <g key={i}>
            {line && (
              <polyline
                points={points.map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke={colors[i]}
                strokeWidth={4.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {series.values.map((v, j) => {
              const base = (horizontal ? top : left) + spacing * (j + 0.5) - group / 2 + i * bar
              const end = horizontal ? toX(v) : toY(v)
              const label = printNumber(v, c.percent)
              const positive = v >= 0
              return (
                <g key={j}>
                  <title>
                    {series.name} · {c.labels[j]}　{label}
                  </title>
                  {line ? (
                    <circle
                      cx={points[j][0]}
                      cy={points[j][1]}
                      r={6.3}
                      fill={colors[i]}
                      stroke={style.base}
                      strokeWidth={2}
                    />
                  ) : horizontal ? (
                    <rect
                      x={Math.min(toX(0), end)}
                      y={base + bar * 0.06}
                      width={Math.abs(end - toX(0))}
                      height={bar * 0.88}
                      fill={colors[i]}
                    />
                  ) : (
                    <rect
                      x={base + bar * 0.06}
                      y={Math.min(toY(0), end)}
                      width={bar * 0.88}
                      height={Math.abs(toY(0) - end)}
                      fill={colors[i]}
                    />
                  )}
                  {chartLabels && (
                    <text
                      fill={style.ink}
                      fontSize={18}
                      fontWeight={620}
                      x={horizontal ? end + (positive ? 11 : -11) : points[j][0]}
                      y={horizontal ? base + bar / 2 + 6 : positive ? end - 17 : end + 26}
                      textAnchor={horizontal ? (positive ? 'start' : 'end') : 'middle'}
                    >
                      {label}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
    </g>
  )
}

function DataTable({ table, theme }: { table: CellStyle; theme: SlideTheme }) {
  const { grid, widths, size, rowHeight } = table
  const palette = themes[theme]
  return (
    <g>
      {[grid.header, ...grid.rows].map((row, i) => (
        <g key={i}>
          {row.map((value, j) => {
            const x = widths.slice(0, j).reduce((n, w) => n + w, 0)
            const width = widths[j],
              y = rowHeight * i
            const lines = wrapText(value, (width - 24) / size)
            const max = Math.max(1, Math.floor((rowHeight - 8) / (size * 1.25)))
            const visible = lines.slice(0, max)
            return (
              <g key={j}>
                <rect
                  x={x}
                  y={y}
                  width={width}
                  height={rowHeight}
                  fill={!i ? palette.brand : i % 2 ? palette.base : palette.soft}
                />
                <path
                  d={`M${x} ${y + rowHeight} h${width}`}
                  stroke={palette.brand}
                  strokeOpacity={0.16}
                  fill="none"
                />
                {visible.map((str, n) => (
                  <text
                    key={n}
                    x={table.align[j] === 'right' ? x + width - 14 : x + 14}
                    y={y + rowHeight / 2 + size * 0.35 + (n - (visible.length - 1) / 2) * size * 1.25}
                    fontSize={size}
                    fontWeight={!i || !j ? 620 : 430}
                    textAnchor={table.align[j] === 'right' ? 'end' : 'start'}
                    fill={i ? palette.ink : onBrand(theme)}
                  >
                    {n === max - 1 && lines.length > max ? str.slice(0, -1) + '…' : str}
                  </text>
                ))}
              </g>
            )
          })}
        </g>
      ))}
    </g>
  )
}

function CoverShade({ piece: p }: { piece: Piece }) {
  const id = 'shade-' + useId().replace(/[^a-z0-9_-]/gi, '')
  return (
    <g>
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0" stopColor={p.color} stopOpacity={p.opacity} />
          <stop offset={p.fade} stopColor={p.color} stopOpacity={p.opacity} />
          <stop offset="1" stopColor={p.color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={'url(#' + id + ')'} />
    </g>
  )
}

function Part({ piece: p, theme }: { piece: Piece; theme: SlideTheme }) {
  const { x, y, w, h, color, shape } = p
  if (p.fade !== undefined) return <CoverShade piece={p} />
  if (shape === 'ellipse')
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={color} />
  if (shape === 'rect') return <rect x={x} y={y} width={w} height={h} fill={color} opacity={p.opacity} />
  if (shape === 'image')
    return (
      <image
        href={p.value}
        x={x}
        y={y}
        width={w}
        height={h}
        preserveAspectRatio={p.crop ? 'xMidYMid slice' : 'xMidYMid meet'}
      />
    )
  if (p.chart)
    return (
      <g transform={`translate(${x} ${y})`}>
        <Plot chart={p.chart} width={w} height={h} theme={theme} />
      </g>
    )
  if (p.table)
    return (
      <g transform={`translate(${x} ${y})`}>
        <DataTable table={p.table} theme={theme} />
      </g>
    )
  if (p.value && containsEquation(p.value))
    return (
      <Suspense fallback={null}>
        <Equation piece={p} />
      </Suspense>
    )
  const size = p.size || 24
  const rows = p.rows || [p.value]
  const measure = unitRun(p, theme)
  const axis = p.align === 'center' ? x + w / 2 : p.align === 'right' ? x + w : x
  return (
    <g
      fill={color}
      fontSize={size}
      fontWeight={p.bold ? 700 : 400}
      textAnchor={p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start'}
    >
      {rows.map((str, n) => (
        <text
          key={n}
          x={axis}
          y={y + h / 2 + size * 0.35 + (n - (rows.length - 1) / 2) * size * (p.leading ?? 1.27)}
        >
          {measure ? (
            <>
              {measure.number}
              <tspan fontSize={measure.px} fontWeight={400}>
                {measure.unit}
              </tspan>
            </>
          ) : (
            str
          )}
        </text>
      ))}
    </g>
  )
}

export const Canvas = memo(
  function Canvas({ deck, page, step }: { deck: Deck; page: number; step?: number }) {
    const slide = deck.slides[page]
    const total = deck.slides.length
    const parts = useMemo(
      () => slideLayout(slide, deck.theme, page + 1, total),
      [slide, deck.theme, page, total],
    )
    const visible = reveal(parts, slide, step)
    return (
      <svg
        role="img"
        aria-label={slide.title || '空白页'}
        className="lyx-slide"
        style={{ fontFamily: canvasFamily(slide.theme || deck.theme) }}
        viewBox="0 0 1280 720"
        xmlns="http://www.w3.org/2000/svg"
      >
        {visible.map((part, i) => (
          <Part key={i} piece={part} theme={slide.theme || deck.theme} />
        ))}
      </svg>
    )
  },
  (a, b) =>
    a.page === b.page &&
    a.step === b.step &&
    a.deck.theme === b.deck.theme &&
    a.deck.slides.length === b.deck.slides.length &&
    a.deck.slides[a.page] === b.deck.slides[b.page],
)
